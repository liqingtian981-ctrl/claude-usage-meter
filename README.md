# usage-meter

在 Claude Code 每个对话的输入框上方，自动显示 Claude 订阅（Pro / Max）的额度剩余情况，全自动，无需任何命令或开关：

- **5 小时额度** 和 **每周额度**：剩余百分比进度条（绿 / 黄 / 红）+ 距离重置的倒计时
- 每次 Claude 回复下方附一行额度摘要（手机 App 上也能看到）
- 状态栏同步显示一行摘要，倒计时每分钟刷新
- 用到 50% / 80% / 90% / 100% 时各弹一次提醒，并告诉你几点恢复
- 支持面板的界面会自动打开「Claude 额度」详情面板：重置时刻（北京时间）、使用建议
- 新对话一打开就显示上次的读数；每次 Claude 回复后自动更新

额度数据来自 Claude 每次回复里带回的限额读数，只有订阅账号才有；用 API Key 时会提示没有数据。

## 安装

在终端会话的输入框里：

```
/plugin install usage-meter --marketplace liqingtian981-ctrl/claude-usage-meter
```

或在 shell 里：

```
claude plugin install usage-meter --marketplace liqingtian981-ctrl/claude-usage-meter
```

桌面应用里（不支持 `/plugin` 时）：点输入框旁的 +，选 Plugins → Add marketplace，填 `liqingtian981-ctrl/claude-usage-meter`，再 Add plugin。

出现 `Add marketplace?` 时输入 `y`，范围选 user（默认），之后所有新会话都会自动生效。
