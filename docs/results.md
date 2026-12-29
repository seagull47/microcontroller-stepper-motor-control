# 实验记录 / Verification

来源核对：课程指导书第 15 题，一型板用户手册与 FD51F_V3 原理图第 4 页，双人答辩工程及甲版报告工程副本。两个目录的源文件和工程配置一致。板载控制器按手册及工程配置识别为 IAP15F2K61S2（STC15F2K60S2 系列），未重新读取芯片签名。独立 A–F 试验和改题用的临时副本不作为发布版本。

Windows · Python 3.11.9 · Node.js 24.16.0 · Keil A51 8.2.7.0

| Image | Code bytes | Intel HEX SHA-256 (Windows CRLF) |
|---|---:|---|
| V1_STAGE | 3160 | `3359b2e988f478f2a9090f0b68dd1d97bc4e29e5dc5fd3e2398015f00755cab4` |
| V2_AUTO | 3402 | `0b328b465bdf79ee05ccfbdc8db77ab82d2b2a1c85daab0d87222b77639f5b1f` |

Both outputs match the original Windows files and Keil assembly listings. On Unix the textual HEX line endings may change file hashes. Keil linking is excluded from the build. The original BL51 evaluation logs report L250 (0800H maximum). No Proteus project was found in the final project.

| 验证 / Check | 结果 / Result |
|---|---|
| A51 and independent assembly | 两版零错误零警告，逐地址字节一致 / match |
| A → B → F → A | 自定义每圈 1025 拍，六段合计 1025，再走 256 拍，回零归 0 / pass |
| V1 default | 90° → 1024, +180° → 3072, P270. Quarter bar 32 px / pass |
| C → D → E → C | 示教、预约存储分区互不覆盖，重启不自行启动 / pass |
| Boundaries | 24 组分度组合、回放容量与循环、存储无应答、ADC 异常、跨午夜 / pass |
| UI | 62 LCD snapshots across both images, stop, release, page changes / pass |

上述结果来自主机模型。甲版实物试用总体正常为组员定性反馈。早期单独 F 版曾确认大屏显示，不能作为乙版或所有集成功能通过的证据。未采集精度、温升、负载和长时间运行数据。本次归档没有连接开发板。

Host checks do not measure shaft angle, speed, supply margins or display timing. V1 trial feedback is qualitative. Historical standalone display success does not establish integrated V2 hardware performance.
