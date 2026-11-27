import { AutoloadPage, addPage, $, request } from '@hydrooj/ui-default';

addPage(new AutoloadPage('ai_chat_floating', () => {
    const toggleBtn = $(`
    <button class="omnibar-toggle" id="ai-chat-toggle" style="bottom: 80px;" data-global-hotkey="">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
            <path d="M21 15C21 15.5304 20.7893 16.0391 20.4142 16.4142C20.0391 16.7893 19.5304 17 19 17H7L3 21V5C3 4.46957 3.21071 3.96086 3.58579 3.58579C3.96086 3.21071 4.46957 3 5 3H19C19.5304 3 20.0391 3.21071 20.4142 3.58579C20.7893 3.96086 21 4.46957 21 5V15Z" stroke="#4D6BFE" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
            <text x="12" y="13" font-size="8" font-weight="bold" fill="#4D6BFE" text-anchor="middle" font-family="Arial, sans-serif">AI</text>
        </svg>
    </button>
`).appendTo('body');

    const chatWindow = $(`
        <div id="ai-chat-window" style="position: fixed; bottom: 150px; right: 20px; width: 480px; max-width: calc(100vw - 40px); height: 600px; max-height: calc(100vh - 180px); background: white; border: 1px solid #e0e0e0; border-radius: 12px; box-shadow: 0 8px 32px rgba(0,0,0,0.2); z-index: 10000; display: none; flex-direction: column; overflow: hidden; transition: all 0.3s ease;">
            <div style="flex-shrink: 0; height: 50px; padding: 16px; display: flex; justify-content: space-between; align-items: center; background: #4D6BFE; color: white;">
                <span style="font-weight: bold;">AI 助手</span>
                <div style="display: flex; gap: 10px; align-items: center;">
                    <button id="ai-chat-maximize" style="background: none; border: none; color: white; font-size: 16px; cursor: pointer; padding: 0; width: 24px; height: 24px;" title="最大化">□</button>
                    <a href="/ai/chat/buy" target="_blank" style="color: white; font-size: 14px; text-decoration: none;">购买次数</a>
                    <button id="ai-chat-close" style="background: none; border: none; color: white; font-size: 20px; cursor: pointer; padding: 0; width: 24px; height: 24px;">×</button>
                </div>
            </div>
            <div style="flex-shrink: 0; padding: 8px 12px; background: #f8f9fa; border-bottom: 1px solid #e0e0e0; display: flex; gap: 8px; flex-wrap: wrap;">
                <button id="ai-get-problem" class="button small" style="padding: 4px 10px; font-size: 12px;">📋 获取题目</button>
                <button id="ai-get-code" class="button small" style="padding: 4px 10px; font-size: 12px;">💻 获取代码</button>
                <button id="ai-get-status" class="button small" style="padding: 4px 10px; font-size: 12px;">📊 获取评测</button>
                <button id="ai-clear-chat" class="button small" style="padding: 4px 10px; font-size: 12px;">🗑️ 清空</button>
            </div>
            <div id="ai-chat-messages" style="flex: 1; overflow-y: auto; padding: 16px; background: #f5f5f5;"></div>
            <div style="flex-shrink: 0; padding: 12px; border-top: 1px solid #e0e0e0; display: flex; gap: 8px; align-items: flex-end; background: white;">
                <textarea id="ai-chat-input" style="flex: 1; padding: 10px; border: 1px solid #ddd; border-radius: 6px; resize: none; min-height: 60px; max-height: 150px; font-family: inherit; font-size: 14px;" placeholder="输入你的问题..."></textarea>
                <button id="ai-chat-send" style="padding: 0 20px; height: 60px; background: #4D6BFE; color: white; border: none; border-radius: 6px; cursor: pointer; font-size: 14px; flex-shrink: 0;"><span class="icon icon-send"></span></button>
            </div>
        </div>
    `).appendTo('body');

    const chatMessages = $('#ai-chat-messages');
    const input = $('#ai-chat-input');
    const messages: Array<{ role: string; content: string }> = [];

    function applyDarkTheme() {
        const isDark = document.documentElement.classList.contains('theme--dark');
        if (isDark) {
            chatWindow.css({ background: '#323334', borderColor: '#323232' });
            $('#ai-chat-messages').css('background', '#2a2a2a');
            $('#ai-chat-input').css({ background: '#3a3a3a', borderColor: '#444', color: '#fff' });
        } else {
            chatWindow.css({ background: 'white', borderColor: '#e0e0e0' });
            $('#ai-chat-messages').css('background', '#f5f5f5');
            $('#ai-chat-input').css({ background: 'white', borderColor: '#ddd', color: '#333' });
        }
    }
    applyDarkTheme();
    new MutationObserver(applyDarkTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });

    let isMaximized = false;
    const originalStyles = {
        width: '480px',
        height: '600px',
        maxWidth: 'calc(100vw - 40px)',
        maxHeight: 'calc(100vh - 180px)',
        bottom: '150px',
        right: '20px',
        left: 'auto',
        top: 'auto',
        borderRadius: '12px',
    };
    const maximizedStyles = {
        width: '95vw',
        height: '92vh',
        maxWidth: '95vw',
        maxHeight: '92vh',
        bottom: '4vh',
        right: '2.5vw',
        left: 'auto',
        top: 'auto',
        borderRadius: '8px',
    };

    toggleBtn.on('click', () => {
        const isVisible = chatWindow.css('display') !== 'none';
        chatWindow.css('display', isVisible ? 'none' : 'flex');
        if (!isVisible) input.focus();
    });
    $('#ai-chat-close').on('click', () => chatWindow.css('display', 'none'));

    // 最大化/还原功能
    $('#ai-chat-maximize').on('click', () => {
        isMaximized = !isMaximized;
        const btn = $('#ai-chat-maximize');
        if (isMaximized) {
            chatWindow.css(maximizedStyles);
            btn.text('❐').attr('title', '还原');
        } else {
            chatWindow.css(originalStyles);
            btn.text('□').attr('title', '最大化');
        }
    });

    input.on('input', function() { this.style.height = 'auto'; this.style.height = Math.min(this.scrollHeight, 150) + 'px'; });

    // 获取页面内容的功能
    function getProblemContent(): string {
        const title = $('.section__title').first().text().trim();
        const content = $('.problem-content, .typo').first().text().trim();
        if (!title && !content) return '';
        return `【题目】${title}\n${content}`;
    }

    function getCodeContent(): string {
        // 方法1: 尝试从 Monaco 编辑器的 textarea 获取（HydroOJ 使用 Monaco）
        const monacoTextarea = $('.monaco-editor textarea');
        if (monacoTextarea.length) {
            const code = monacoTextarea.val()?.toString().trim();
            if (code) return `【我的代码】\n\`\`\`\n${code}\n\`\`\``;
        }

        // 方法2: 尝试从代码提交区域的 textarea 获取
        const codeTextarea = $('textarea[name="code"], #code, .code-editor textarea, [data-id="code"]');
        if (codeTextarea.length) {
            const code = codeTextarea.val()?.toString().trim();
            if (code) return `【我的代码】\n\`\`\`\n${code}\n\`\`\``;
        }

        // 方法3: 尝试从全局变量获取（HydroOJ 有时会将代码存入全局）
        if (typeof window !== 'undefined') {
            const win = window as any;
            if (win.editor?.getValue) {
                const code = win.editor.getValue().trim();
                if (code) return `【我的代码】\n\`\`\`\n${code}\n\`\`\``;
            }
            if (win.monaco?.editor?.getModels) {
                const models = win.monaco.editor.getModels();
                if (models.length > 0) {
                    const code = models[0].getValue().trim();
                    if (code) return `【我的代码】\n\`\`\`\n${code}\n\`\`\``;
                }
            }
        }

        // 方法4: 尝试获取页面中的代码块（用于查看他人代码或题解页面）
        const codeBlocks = $('pre code');
        if (codeBlocks.length) {
            return `【代码】\n\`\`\`\n${codeBlocks.first().text().trim()}\n\`\`\``;
        }
        return '';
    }

    function getStatusContent(): string {
        // 方法1: 优先从 HydroOJ 注入的 UiContext.rdoc 获取（最准确）
        const win = window as any;
        const rdoc = win.UiContext?.rdoc;
        if (rdoc) {
            const statusMap: Record<number, string> = {
                0: '等待中', 1: '通过 (AC)', 2: '编译错误', 3: '答案错误 (WA)',
                4: '运行时错误', 5: '时间超限 (TLE)', 6: '内存超限 (MLE)',
                7: '输出超限', 8: '格式错误', 9: '系统错误', 10: '忽略',
                11: '等待重测', 12: '编译中', 13: '运行中', 20: '部分分',
                21: '被 hack', 22: '取消'
            };
            let result = '';
            result += `评测状态: ${statusMap[rdoc.status] || `状态码 ${rdoc.status}`}\n`;
            if (rdoc.score !== undefined) result += `得分: ${rdoc.score}\n`;
            if (rdoc.time !== undefined) result += `运行时间: ${rdoc.time} ms\n`;
            if (rdoc.memory !== undefined) result += `内存使用: ${Math.round(rdoc.memory / 1024)} MB\n`;
            if (rdoc.language) result += `语言: ${rdoc.language}\n`;
            return `【评测结果】\n${result}`;
        }

        // 方法2: 从页面 DOM 元素获取（HydroOJ /record/ 页面结构）
        // 状态: #status 区域内的 .record-status--text
        const statusEl = $('#status .record-status--text').first();
        const status = statusEl.text().trim();

        // 分数: #summary dl 中的 dd（紧随 dt 包含 "Score" 的 dd）
        let score = '';
        const summaryDts = $('#summary dt');
        const summaryDds = $('#summary dd');
        summaryDts.each((i, dt) => {
            if ($(dt).text().includes('Score')) {
                score = $(summaryDds[i]).text().trim();
                return false;
            }
        });

        // 时间: #summary dl 中 dt 包含 "Total Time" 的 dd（格式如 123ms 或 ≥123ms）
        let time = '';
        summaryDts.each((i, dt) => {
            const text = $(dt).text();
            if (text.includes('Total Time') || text.includes('Peak Time')) {
                const t = $(summaryDds[i]).text().trim();
                if (!time) time = t;
                return false;
            }
        });

        // 内存: #summary dl 中 dt 包含 "Peak Memory" 的 dd（格式如 256KB 或 ≥1MB）
        let memory = '';
        summaryDts.each((i, dt) => {
            const text = $(dt).text();
            if (text.includes('Peak Memory')) {
                memory = $(summaryDds[i]).text().trim();
                return false;
            }
        });

        let result = '';
        if (status) result += `评测状态: ${status}\n`;
        if (score) result += `得分: ${score}\n`;
        if (time) result += `运行时间: ${time}\n`;
        if (memory) result += `内存使用: ${memory}\n`;

        return result ? `【评测结果】\n${result}` : '';
    }

    $('#ai-get-problem').on('click', () => {
        const content = getProblemContent();
        if (content) {
            input.val(input.val() + (input.val() ? '\n\n' : '') + content);
            input.focus();
        } else {
            alert('未检测到题目内容，请确保你在题目页面');
        }
    });

    $('#ai-get-code').on('click', () => {
        const content = getCodeContent();
        if (content) {
            input.val(input.val() + (input.val() ? '\n\n' : '') + content);
            input.focus();
        } else {
            alert('未检测到代码，请确保你在代码编辑页面');
        }
    });

    $('#ai-get-status').on('click', () => {
        const content = getStatusContent();
        if (content) {
            input.val(input.val() + (input.val() ? '\n\n' : '') + content);
            input.focus();
        } else {
            alert('未检测到评测结果，请确保你在评测记录页面');
        }
    });

    $('#ai-clear-chat').on('click', () => {
        messages.length = 0;
        chatMessages.empty();
    });

    // Markdown 渲染函数
    function renderMarkdown(text: string): string {
        // 先提取代码块，避免内容被 escapeHtml 转义
        const codeBlocks: Array<{ placeholder: string; html: string }> = [];
        let processedText = text.replace(/```(\w*)\n([\s\S]*?)```/g, (match, lang, code) => {
            const placeholder = `\x00CODE_BLOCK_${codeBlocks.length}\x00`;
            const blockHtml = `<pre class="syntax-hl" style="background: #1e1e1e; color: #d4d4d4; padding: 12px; border-radius: 6px; overflow-x: auto; margin: 8px 0; font-size: 13px;"><code class="language-${lang || 'plaintext'}" style="font-family: 'Courier New', monospace;">${escapeHtml(code.trim())}</code></pre>`;
            codeBlocks.push({ placeholder, html: blockHtml });
            return placeholder;
        });

        // 提取行内代码
        const inlineCodes: Array<{ placeholder: string; html: string }> = [];
        processedText = processedText.replace(/`([^`]+)`/g, (match, code) => {
            const placeholder = `\x00INLINE_CODE_${inlineCodes.length}\x00`;
            inlineCodes.push({ placeholder, html: `<code style="background: rgba(0,0,0,0.08); padding: 2px 6px; border-radius: 3px; font-family: monospace; font-size: 13px;">${escapeHtml(code)}</code>` });
            return placeholder;
        });

        // 对剩余文本进行 HTML 转义
        let html = escapeHtml(processedText);

        // 表格
        html = html.replace(/\|(.+)\|\n\|[-:\s|]+\|\n((?:\|.+\|\n?)+)/g, (match, header, rows) => {
            const headers = header.split('|').map((h: string) => h.trim()).filter(Boolean);
            const rowData = rows.trim().split('\n').map((row: string) => 
                row.split('|').map((cell: string) => cell.trim()).filter(Boolean)
            );
            
            let tableHtml = '<table style="border-collapse: collapse; margin: 8px 0; width: 100%; font-size: 13px;">';
            tableHtml += '<thead><tr>' + headers.map((h: string) => `<th style="border: 1px solid #ddd; padding: 8px; background: #f0f0f0; text-align: left;">${h}</th>`).join('') + '</tr></thead>';
            tableHtml += '<tbody>' + rowData.map((row: string[]) => 
                '<tr>' + row.map((cell: string) => `<td style="border: 1px solid #ddd; padding: 8px;">${cell}</td>`).join('') + '</tr>'
            ).join('') + '</tbody></table>';
            return tableHtml;
        });

        // 标题 (# ## ###)
        html = html.replace(/^#### (.+)$/gm, '<h4 style="margin: 12px 0 8px; font-size: 15px;">$1</h4>');
        html = html.replace(/^### (.+)$/gm, '<h3 style="margin: 14px 0 10px; font-size: 16px;">$1</h3>');
        html = html.replace(/^## (.+)$/gm, '<h2 style="margin: 16px 0 12px; font-size: 18px; border-bottom: 1px solid #eee; padding-bottom: 6px;">$1</h2>');
        html = html.replace(/^# (.+)$/gm, '<h1 style="margin: 18px 0 14px; font-size: 20px;">$1</h1>');

        // 加粗 (**text**)
        html = html.replace(/\*\*(.+?)\*\*/g, '<strong style="font-weight: 600;">$1</strong>');

        // 斜体 (*text*)
        html = html.replace(/\*(.+?)\*/g, '<em style="font-style: italic;">$1</em>');

        // 删除线 (~~text~~)
        html = html.replace(/~~(.+?)~~/g, '<del style="text-decoration: line-through;">$1</del>');

        // 链接 [text](url)
        html = html.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" style="color: #4D6BFE; text-decoration: none;">$1</a>');

        // 无序列表 (- item 或 * item)
        html = html.replace(/(?:^|\n)((?:[\s]*[-*][\s].+\n?)+)/g, (match, list) => {
            const items = list.trim().split('\n').map((line: string) => {
                const item = line.replace(/^[\s]*[-*][\s]/, '');
                return `<li style="margin: 4px 0; line-height: 1.6;">${item}</li>`;
            }).join('');
            return `<ul style="margin: 8px 0; padding-left: 20px;">${items}</ul>`;
        });

        // 有序列表 (1. item)
        html = html.replace(/(?:^|\n)((?:[\s]*\d+\.[\s].+\n?)+)/g, (match, list) => {
            const items = list.trim().split('\n').map((line: string) => {
                const item = line.replace(/^[\s]*\d+\.[\s]/, '');
                return `<li style="margin: 4px 0; line-height: 1.6;">${item}</li>`;
            }).join('');
            return `<ol style="margin: 8px 0; padding-left: 20px;">${items}</ol>`;
        });

        // 引用 (> text)
        html = html.replace(/(?:^|\n)((?:>[\s]?.+\n?)+)/g, (match, quote) => {
            const content = quote.replace(/^>[\s]?/gm, '').trim();
            return `<blockquote style="border-left: 4px solid #4D6BFE; margin: 8px 0; padding: 8px 12px; background: rgba(77, 107, 254, 0.08); color: #555;">${content}</blockquote>`;
        });

        // 水平线 (--- 或 ***)
        html = html.replace(/\n---\n/g, '<hr style="border: none; border-top: 1px solid #ddd; margin: 16px 0;">');
        html = html.replace(/\n\*\*\*\n/g, '<hr style="border: none; border-top: 1px solid #ddd; margin: 16px 0;">');

        // 换行处理
        html = html.replace(/\n\n/g, '</p><p style="margin: 8px 0; line-height: 1.6;">');
        html = html.replace(/\n/g, '<br>');

        // 包裹段落
        if (!html.startsWith('<')) {
            html = `<p style="margin: 8px 0; line-height: 1.6;">${html}</p>`;
        }

        // 还原行内代码占位符
        inlineCodes.forEach(({ placeholder, html: codeHtml }) => {
            html = html.replace(placeholder, codeHtml);
        });

        // 还原代码块占位符
        codeBlocks.forEach(({ placeholder, html: codeHtml }) => {
            html = html.replace(placeholder, codeHtml);
        });

        return html;
    }

    // 流式发送：逐字渲染答案，学生不用等整段生成完
    async function sendMessage() {
        const content = input.val().trim();
        if (!content) return;

        messages.push({ role: 'user', content });
        chatMessages.append(`<div class="messagepad__message side--self" style="margin-bottom: 12px;"><div class="messagepad__message__body" style="margin-bottom: 0; max-width: 85%;">${renderMarkdown(content)}</div></div>`);
        input.val('');
        input.css('height', '60px');
        chatMessages.scrollTop(chatMessages[0].scrollHeight);

        const bubbleId = `ai-reply-${Date.now()}`;
        chatMessages.append(`<div class="messagepad__message side--other" style="margin-bottom: 12px;"><div id="${bubbleId}" class="messagepad__message__body" style="margin-bottom: 0; max-width: 90%;"><span style="opacity: 0.6;">AI正在思考...</span></div></div>`);
        const bubble = $(`#${bubbleId}`);
        const scrollDown = () => { chatMessages.scrollTop(chatMessages[0].scrollHeight); };
        scrollDown();

        let answer = '';
        let quota: any = null;
        let renderTimer: any = null;
        let switchedNote = '';

        const paint = (withCursor: boolean) => {
            const cursor = withCursor ? '<span style="opacity: 0.45;">▍</span>' : '';
            bubble.html(switchedNote + renderMarkdown(answer) + cursor);
            scrollDown();
        };
        // 逐字重排 markdown 开销不小，按 120ms 节流
        const schedulePaint = () => {
            if (renderTimer) return;
            renderTimer = window.setTimeout(() => { renderTimer = null; paint(true); }, 120);
        };
        const stopTimer = () => { if (renderTimer) { clearTimeout(renderTimer); renderTimer = null; } };
        const showError = (text: string) => {
            stopTimer();
            bubble.html(`<span style="color: var(--error-color, #f44336);">错误: ${escapeHtml(text)}</span>`);
            scrollDown();
        };

        try {
            const resp = await fetch('/ai/chat/stream', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
                body: JSON.stringify({ messages }),
            });

            const contentType = resp.headers.get('content-type') || '';
            if (!contentType.includes('text/event-stream')) {
                // 前置校验失败（未登录 / 额度用尽 / 服务繁忙）时后端仍返回 JSON
                const data = await resp.json().catch(() => ({} as any));
                throw new Error(data.error || `服务器返回异常 (HTTP ${resp.status})`);
            }

            const reader = resp.body.getReader();
            const decoder = new TextDecoder();
            let buffer = '';

            while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                buffer += decoder.decode(value, { stream: true });

                let sep = buffer.indexOf('\n\n');
                while (sep >= 0) {
                    const frame = buffer.slice(0, sep);
                    buffer = buffer.slice(sep + 2);
                    sep = buffer.indexOf('\n\n');

                    for (const line of frame.split('\n')) {
                        if (!line.startsWith('data:')) continue;
                        const payload = line.slice(5).trim();
                        if (!payload) continue;

                        let evt: any;
                        try { evt = JSON.parse(payload); } catch { continue; }

                        if (evt.error) throw new Error(evt.error);
                        if (evt.delta) { answer += evt.delta; schedulePaint(); }
                        if (evt.done) quota = evt.quota || null;
                        // 首选模型挂了、后端自动换了别的模型顶上，提示一下学生
                        if (evt.switched && evt.switched.message) {
                            switchedNote = `<div style="margin-bottom: 8px; padding: 6px 10px; border-radius: 6px; background: rgba(77, 107, 254, 0.08); color: #4D6BFE; font-size: 12px;">⚡ ${escapeHtml(evt.switched.message)}</div>`;
                            if (answer) paint(true);
                        }
                        // 浏览器自动化通路要等整段生成完才有内容，先把等待时长显示出来
                        if (evt.progress !== undefined && !answer) {
                            bubble.html(`<span style="opacity: 0.6;">AI正在思考中…已等待 ${evt.progress} 秒</span>`);
                            scrollDown();
                        }
                    }
                }
            }

            stopTimer();
            if (!answer.trim()) {
                showError('模型没有返回内容，请重试');
                return;
            }

            messages.push({ role: 'assistant', content: answer });
            const quotaText = quota ? `<div style="margin-top: 8px; padding-top: 8px; border-top: 1px solid #e0e0e0; font-size: 12px; opacity: 0.6;">💡 剩余次数: 今日 ${quota.daily} 次, 永久 ${quota.permanent} 次</div>` : '';
            bubble.html(`${switchedNote}${renderMarkdown(answer)}${quotaText}`);
            scrollDown();

            // 代码高亮
            import('@hydrooj/ui-default/components/highlighter/prismjs').then((module) => {
                if (module.default?.Prism) {
                    chatMessages.find('pre code').get().forEach((code) => module.default.Prism.highlightElement(code));
                }
            });
        } catch (e) {
            stopTimer();
            // 已经收到的部分内容保留下来，只在末尾提示中断原因
            if (answer.trim()) {
                bubble.html(`${switchedNote}${renderMarkdown(answer)}<div style="margin-top: 8px; font-size: 12px; color: var(--error-color, #f44336);">${escapeHtml(e.message)}</div>`);
                scrollDown();
            } else {
                showError(e.message);
            }
        }
    }

    $('#ai-chat-send').on('click', sendMessage);
    input.on('keypress', (e) => { if (e.which === 13 && !e.shiftKey) { e.preventDefault(); sendMessage(); } });

    function escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }
}));
