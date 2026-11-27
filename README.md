# AI 助手

> ai-assistant 2.1.0 · HydroOJ 插件

AI 助手（全站右下角悬浮窗 + 硬币计费）

## 演示视频

> 视频正在制作中，完成后会放在本仓库 Release 的 `video` 标签下。

## 功能

- AI 助手（全站右下角悬浮窗 + 硬币计费）

## 路由

`/ai/chat`、`/ai/chat/buy`

## 安装

```bash
# 1. 放进 Hydro 的 addons 目录
git clone https://github.com/<your-name>/hydro-addon-ai-assistant.git /root/.hydro/addons/ai-assistant

# 2. 登记到 /root/.hydro/addon.json 的 addons 数组
#    形如 "/root/.hydro/addons/ai-assistant"

# 3. 重启
pm2 restart hydrooj
```

## 配置

安装后在「控制面板 → 系统设置」中搜索 `ai-assistant` 对应的配置项。部分插件需要先安装同站点的其他插件（如宠物/课程依赖硬币系统），请按「功能」一节说明准备。

## 兼容

- HydroOJ 5.x Community
- Node.js 18+

## License

MIT，详见 [LICENSE](./LICENSE)
