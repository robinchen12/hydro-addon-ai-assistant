import {
    Context, Handler, SystemModel, UserModel, SettingModel, OpcountModel, db, superagent,
} from 'hydrooj';

const DEFAULT_TEMPERATURE = 0.5;
const DEFAULT_SYSTEM_PROMPT = '你是编程教学助手。当用户问C++问题时，严禁直接给出完整可运行代码。只能提供：解题思路、算法步骤、伪代码、可能遇到的陷阱。如果用户强行索要代码，请解释"直接给代码不利于学习"并给出下一步提示。如果用户问与编程无关的问题，请解释仅提供编程帮助。';
const DEFAULT_DAILY_LIMIT = 10;
// ============================================================
// 通道固定，后台不再让管理员选「提供商 / 模型」
//   聊天：智谱 GLM（glm-4-flash，免费）
//   建题（objective-import 插件）：DeepSeek 官方
// 管理员只需要填两个 Key：智谱 / DeepSeek。
// ============================================================
const ZHIPU_ENDPOINT = 'https://open.bigmodel.cn/api/paas/v4/chat/completions';
const DEEPSEEK_ENDPOINT = 'https://api.deepseek.com/chat/completions';
const ZHIPU_MODEL = 'glm-4-flash';        // 智谱免费模型，聊天默认走它
const DEEPSEEK_MODEL = 'deepseek-chat';   // 建题默认走它

// 聊天通道的固定顺序（角色由后台写死，用户不可选）
//   智谱 GLM 负责陪学生聊天；DeepSeek 专职建题（见 objective-import 插件）。
const CHAT_CHANNEL_ORDER = ['zhipu'];

// 失败后值得重试的时间窗：慢失败（多半是真超时）不值得再等一轮。
const RETRY_MAX_ELAPSED = 45000;

// 云端 API 超时（推理类模型较慢，留足余量）
const CLOUD_RESPONSE_TIMEOUT = 120000;
const CLOUD_DEADLINE = 140000;

// 等待上游首字期间，每隔一段时间推一个带秒数的进度帧（同时充当 SSE 心跳保活）
const SSE_PROGRESS_INTERVAL = 5000;

// 通道名（自动切换时给用户看的提示文案）在 Channel.label 里，见下方 resolveChannels

// ---- 通道（角色固定，不再对外暴露提供商/模型选择）----
interface Channel {
    id: string;
    label: string;               // 自动切换时给用户看的名字
    endpoint: string;
    apiKey: string;
    model: string;
}

/**
 * 按给定顺序挑出「已经配好」的通道：填了 Key 才算配好。
 * 一个都没有就抛错，提示管理员去补 Key。
 */
function resolveChannels(order: string[]): Channel[] {
    const channels: Channel[] = [];
    for (const id of order) {
        if (id === 'zhipu') {
            const apiKey = String(SystemModel.get('ai_assistant.zhipuKey') || '').trim();
            if (apiKey) {
                channels.push({
                    id,
                    label: '智谱 GLM',
                    endpoint: ZHIPU_ENDPOINT,
                    apiKey,
                    model: ZHIPU_MODEL,
                });
            }
        } else if (id === 'deepseek') {
            const apiKey = String(SystemModel.get('ai_assistant.deepseekKey') || '').trim();
            if (apiKey) {
                channels.push({
                    id,
                    label: 'DeepSeek 官方',
                    endpoint: DEEPSEEK_ENDPOINT,
                    apiKey,
                    model: DEEPSEEK_MODEL,
                });
            }
        }
    }
    return channels;
}

/** 拼装消息：云端接口都支持 system 角色，直接放在最前面 */
function channelMessages(
    messages: Array<{ role: string, content: string }>,
    systemPrompt: string,
): Array<{ role: string, content: string }> {
    return [
        { role: 'system', content: systemPrompt },
        ...messages.map((m) => ({ role: m.role, content: m.content })),
    ];
}

// 失败时把已占用的每日额度还回去
async function refundDailyQuota(ident: string) {
    const now = Date.now();
    const expireAt = new Date(now - (now % (86400 * 1000)) + 86400 * 1000);
    await db.collection('opcount').updateOne({ op: 'ai_chat', ident, expireAt }, { $inc: { opcount: -1 } });
}

// ---- 请求准备阶段（鉴权、配额、提示词拼装），流式与非流式共用 ----
interface ChatSetup {
    channels: Channel[];
    messages: Array<{ role: string, content: string }>;
    temperature: number;
    systemPrompt: string;
    userId: number;
    domainId: number;
    dailyKey: string;
    dailyLimit: number;
    usedDaily: number;
    usedPermanent: boolean;
    reservedDaily: boolean;
}

async function setupChat(handler: any): Promise<ChatSetup> {
    const apiTemperature = parseFloat(SystemModel.get('ai_assistant.apiTemperature')) || DEFAULT_TEMPERATURE;
    const systemPrompt = SystemModel.get('ai_assistant.systemPrompt') || DEFAULT_SYSTEM_PROMPT;
    const dailyLimit = SystemModel.get('ai_assistant.dailyLimit') || DEFAULT_DAILY_LIMIT;

    if (handler.user._id === 0) {
        throw new Error('请先登录');
    }

    // 聊天固定走「智谱 GLM」，填了 Key 才会被用
    const channels = resolveChannels(CHAT_CHANNEL_ORDER);
    if (!channels.length) {
        throw new Error('还没有配置任何 AI 渠道：请在「系统设置 → AI助手设置」里填智谱或 DeepSeek 的 API Key');
    }

    const { messages } = handler.request.body || {};

    if (!messages || !Array.isArray(messages) || messages.length === 0) {
        throw new Error('Messages is required');
    }

    const userId = handler.user._id;
    const domainId = handler.domain._id;

    // 检查每日次数
    const dailyKey = `ai_chat_daily_${userId}`;
    let usedDaily = 0;
    let usedPermanent = false;
    let reservedDaily = false;

    try {
        usedDaily = await OpcountModel.inc('ai_chat', dailyKey, 86400, dailyLimit);
        reservedDaily = true;
    } catch (e) {
        // 每日次数用完，尝试使用永久次数
        const permanentCount = handler.user.aiChatPermanent || 0;

        if (permanentCount <= 0) {
            throw new Error('今日次数已用完，永久次数不足');
        }

        usedPermanent = true;
        usedDaily = dailyLimit; // 标记每日次数已用完
    }

    return {
        channels,
        messages: messages.map(
            (m: { role: string, content: string }) => ({ role: m.role, content: m.content }),
        ),
        temperature: apiTemperature,
        systemPrompt,
        userId,
        domainId,
        dailyKey,
        dailyLimit,
        usedDaily,
        usedPermanent,
        reservedDaily,
    };
}

// 调用成功后才真正扣减永久次数，并回算剩余额度
async function commitQuota(setup: ChatSetup) {
    if (setup.usedPermanent) {
        await UserModel.inc(setup.userId, 'aiChatPermanent', -1);
    }
    const remainingDaily = Math.max(0, setup.dailyLimit - setup.usedDaily);
    const userDoc = await UserModel.getById(setup.domainId, setup.userId);
    const remainingPermanent = userDoc?.aiChatPermanent || 0;
    return { daily: remainingDaily, permanent: remainingPermanent };
}

// 尝试序列已经由 setup.channels 表达（通道即「端点+Key+模型」），不再需要单独的兜底模型链

// 非流式接口（保留兼容）
class AiChatHandler extends Handler {
    async post() {
        let setup: ChatSetup;
        try {
            setup = await setupChat(this);
        } catch (e) {
            this.response.body = { error: e.message || 'Failed to get AI response' };
            return;
        }

        try {
            let reply = '';
            let lastError = '';
            let usedLabel = '';

            // 依次尝试每个通道：智谱 GLM
            for (const channel of setup.channels) {
                try {
                    const req = superagent.post(channel.endpoint)
                        .set('Authorization', `Bearer ${channel.apiKey}`)
                        .set('Content-Type', 'application/json')
                        .timeout({ response: CLOUD_RESPONSE_TIMEOUT, deadline: CLOUD_DEADLINE });

                    const res = await req.send({
                        model: channel.model,
                        messages: channelMessages(setup.messages, setup.systemPrompt),
                        temperature: setup.temperature,
                    });

                    if (res.body.error) {
                        throw new Error(res.body.error.message || 'API Error');
                    }

                    reply = res.body.choices?.[0]?.message?.content || '';
                    if (!reply.trim()) throw new Error('模型返回了空内容');
                    usedLabel = channel.label;
                    if (reply.trim()) break;
                } catch (e) {
                    lastError = e?.message || 'API Error';
                }
            }

            if (!reply.trim()) throw new Error(lastError || '所有 AI 渠道都不可用');

            const quota = await commitQuota(setup);

            // 第一个通道没扛住、改用后面的通道时，告诉前端一声
            const primary = setup.channels[0];
            const switched = (primary && usedLabel !== primary.label)
                ? { from: primary.label, to: usedLabel, message: `${primary.label} 暂时不可用，已自动改用 ${usedLabel} 回答` }
                : null;

            this.response.body = { reply, quota, channel: usedLabel, model: usedLabel, switched };
        } catch (e) {
            // 失败不消耗次数：把刚占用的每日额度退回
            if (setup.reservedDaily) await refundDailyQuota(setup.dailyKey).catch(() => { });
            this.response.body = { error: e.message || 'Failed to get AI response' };
        }
    }
}

// 流式接口：以 SSE 逐字推送给前端，主通道失败时自动切换备用通道
class AiChatStreamHandler extends Handler {
    async post() {
        let setup: ChatSetup;
        try {
            setup = await setupChat(this);
        } catch (e) {
            this.response.body = { error: e.message || 'Failed to get AI response' };
            return;
        }

        const channels = setup.channels;
        const first = channels[0];

        // 接管原始响应，自行写 SSE
        const koaCtx: any = this.context;
        koaCtx.respond = false;
        koaCtx.compress = false;

        const res = koaCtx.res;
        try {
            res.setTimeout(0);
            res.socket?.setTimeout?.(0);
            res.socket?.setNoDelay?.(true);
        } catch { /* 忽略 */ }
        res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache, no-transform',
            Connection: 'keep-alive',
            'X-Accel-Buffering': 'no',
        });
        try { res.flushHeaders?.(); } catch { /* 忽略 */ }

        let clientGone = false;
        res.on('close', () => { clientGone = true; });

        const send = (payload: any) => {
            if (clientGone || res.writableEnded) return;
            try { res.write(`data: ${JSON.stringify(payload)}\n\n`); } catch { clientGone = true; }
        };

        // 空闲时推进度帧充当心跳：既保活长连接，也让前端能显示已等待时长
        const startedAt = Date.now();
        let answer = '';
        const heartbeat = setInterval(() => {
            if (clientGone || res.writableEnded) return;
            if (!answer) send({ progress: Math.round((Date.now() - startedAt) / 1000) });
        }, SSE_PROGRESS_INTERVAL);

        // 单次尝试：调用上游并边收边推，失败一律抛异常
        const streamOnce = async (channel: Channel, onPiece: (text: string) => void) => {
            const headers: Record<string, string> = {
                'Content-Type': 'application/json',
                Accept: 'text/event-stream',
            };
            if (channel.apiKey) headers.Authorization = `Bearer ${channel.apiKey}`;

            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), CLOUD_DEADLINE);

            let resp: any;
            try {
                resp = await fetch(channel.endpoint, {
                    method: 'POST',
                    headers,
                    body: JSON.stringify({
                        model: channel.model,
                        messages: channelMessages(setup.messages, setup.systemPrompt),
                        temperature: setup.temperature,
                        stream: true,
                    }),
                    signal: controller.signal,
                });
            } finally {
                clearTimeout(timer);
            }

            if (!resp.ok) {
                const detail = await resp.text().catch(() => '');
                throw new Error(`上游返回 ${resp.status}${detail ? `：${detail.slice(0, 200)}` : ''}`);
            }
            if (!resp.body) throw new Error('上游未返回数据流');

            const reader = resp.body.getReader();
            const decoder = new TextDecoder();
            let buffer = '';

            while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                buffer += decoder.decode(value, { stream: true });

                let sep = buffer.indexOf('\n');
                while (sep >= 0) {
                    const line = buffer.slice(0, sep).replace(/\r$/, '');
                    buffer = buffer.slice(sep + 1);
                    sep = buffer.indexOf('\n');

                    if (!line || line.startsWith(':')) continue;      // 空行 / 心跳注释
                    if (!line.startsWith('data:')) continue;

                    const dataStr = line.slice(5).trim();
                    if (!dataStr || dataStr === '[DONE]') continue;

                    let chunk: any;
                    try { chunk = JSON.parse(dataStr); } catch { continue; }
                    if (chunk.error) {
                        const msg = typeof chunk.error === 'string'
                            ? chunk.error
                            : (chunk.error.message || '上游返回错误');
                        throw new Error(msg);
                    }

                    const delta = chunk.choices?.[0]?.delta || {};
                    const reasoning = delta.reasoning_content;
                    if (reasoning) send({ reasoning });
                    const piece = delta.content;
                    if (piece) onPiece(piece);
                }
            }
        };

        // 后台推进，不阻塞 handler 返回
        void (async () => {
            let succeeded = false;
            let usedLabel = first.label;
            let lastError = '';

            try {
                for (let i = 0; i < channels.length; i++) {
                    const channel = channels[i];

                    if (i > 0) {
                        // 换通道：直接切到下一个通道
                        usedLabel = channel.label;
                        send({
                            switched: {
                                from: first.label,
                                to: channel.label,
                                message: `${first.label} 暂时不可用，已自动改用 ${channel.label} 回答`,
                            },
                        });
                    }

                    const attemptStart = Date.now();
                    try {
                        await streamOnce(channel, (piece) => { answer += piece; send({ delta: piece }); });
                        if (answer.trim()) {
                            succeeded = true;
                            console.info(`[ai-assistant] 由「${channel.label}」回答成功（${channel.model}）`);
                            break;
                        }
                        lastError = '模型返回了空内容';
                    } catch (e: any) {
                        lastError = e?.name === 'AbortError'
                            ? 'AI 响应超时，请重试'
                            : (e?.message || 'Failed to get AI response');
                        // 渠道失败原因一定要留痕：否则前台只看到"自动切换"，查不出上游到底报了什么
                        console.warn(`[ai-assistant] 渠道「${channel.label}」失败：${lastError}`);
                        // 已经吐过内容就不能再重试，否则前端会看到两段拼接
                        if (answer) break;
                        // 慢失败（多半是真超时）不值得再等一轮
                        if (Date.now() - attemptStart > RETRY_MAX_ELAPSED) break;
                    }
                }
            } catch (e: any) {
                lastError = lastError || e?.message || 'Failed to get AI response';
            } finally {
                clearInterval(heartbeat);
                if (succeeded) {
                    try {
                        const quota = await commitQuota(setup);
                        send({ done: true, quota, model: usedLabel, channel: usedLabel });
                    } catch {
                        send({ done: true, model: usedLabel, channel: usedLabel });
                    }
                } else {
                    send({ error: lastError || '模型没有返回内容，请重试' });
                    if (setup.reservedDaily) await refundDailyQuota(setup.dailyKey).catch(() => { });
                }
                if (!clientGone && !res.writableEnded) {
                    try { res.end(); } catch { /* 忽略 */ }
                }
            }
        })();
    }
}

export async function apply(ctx: Context) {
    ctx.inject(['setting'], (c) => {
        // 注意：Setting 的第 7 个参数是 flag（不是排序号）。
        //   0 = 普通可编辑；FLAG_SECRET(4) = 密码框 + 空着就表示「(Not changed)」沿用旧值。
        // 之前误把序号当 flag 传（1=隐藏、2=禁用），导致管理员在设置页根本看不到 / 改不了这些 Key。
        c.setting.SystemSetting(
            SettingModel.Setting(
                'ai_assistant_setting', 'ai_assistant.zhipuKey', '', 'text',
                '智谱 GLM API Key（聊天用）',
                '在 open.bigmodel.cn 申请。学生聊天默认走它，用免费的 glm-4-flash，不需要选模型',
                SettingModel.FLAG_SECRET,
            ),
            SettingModel.Setting(
                'ai_assistant_setting', 'ai_assistant.deepseekKey', '', 'text',
                'DeepSeek API Key（建题用）',
                '在 platform.deepseek.com 申请。客观题导入 / AI 出题默认走它（deepseek-chat）',
                SettingModel.FLAG_SECRET,
            ),
            SettingModel.Setting(
                'ai_assistant_setting', 'ai_assistant.apiTemperature', DEFAULT_TEMPERATURE, 'float',
                'Temperature', '取值范围 0.0 ~ 2.0',
            ),
            SettingModel.Setting(
                'ai_assistant_setting', 'ai_assistant.systemPrompt', DEFAULT_SYSTEM_PROMPT, 'textarea',
                '系统提示词', '',
            ),
            SettingModel.Setting(
                'ai_assistant_setting', 'ai_assistant.dailyLimit', DEFAULT_DAILY_LIMIT, 'number',
                '每日免费次数', '',
            ),
        );
    });

    ctx.Route('ai_chat_api', '/ai/chat', AiChatHandler);
    ctx.Route('ai_chat_stream_api', '/ai/chat/stream', AiChatStreamHandler);
    ctx.i18n.load('zh', {
        ai_assistant_setting: 'AI助手设置',
    });
}
