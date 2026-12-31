# 数据平台发布说明

本版本完善了 **预览模式**：原始文件与 owl IR 内容可在同一个组件中切换。

## 变更内容

- 支持 `original` 与 `content` 双模式
- 原始文本按编码正常显示
- PDF 直接交给浏览器原生阅读器

## 快速验证

| 场景 | 默认模式 |
|---|---|
| PDF / 图片 | 原貌 |
| Markdown / Office | 内容 |

```sh
owl -format json-slices report.pdf -o report-slices
```
