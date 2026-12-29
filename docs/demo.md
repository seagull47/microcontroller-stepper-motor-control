# 演示与流程 / Demo

以下为主机指令模型截取的四行字符，不是实物照片。Snapshots from the host model, not board photographs. The clock value is a fixture.

```mermaid
flowchart TD
  Start([Reset]) --> Init[GPIO / LCD / T0]
  Init --> S[前台任务 Service page]
  S --> K{Key due?}
  K -->|Yes| D[Scan and debounce]
  D --> Stop{S12?}
  Stop -->|Yes| Cancel[Release coils and cancel task]
  Stop -->|No| Dispatch[Dispatch command]
  Cancel --> S
  Dispatch --> S
  K -->|No| R{LCD due?}
  R -->|Yes| Draw[Read RTC and refresh display]
  Draw --> S
  R -->|No| S
  T([T0 IRQ]) --> F[Save context and divide ticks]
  F --> Run{Active and unpaused?}
  Run -->|Yes| U[Update ramp and phase accumulator]
  U --> M[Step if due and check remaining travel]
  M --> X[Restore and RETI]
  Run -->|No| X
```

## V1

S6 进角度页，S13 选目标，S6 执行 90°，停稳后 S8 回零。S12 回菜单。S7 进分度，S13 选分度，S6 启动，S13 暂停或继续。结束后回菜单，S8 进入图形，S14 设零，确认正转，S13、S6 走 90°。S14 设零会重建参考点。每次按键都先松开。

## V2

S6 进示教，S13 新录会清除内存记录，S6 启动，S12 收段，S13 退出录制，S14 回放。旋钮页 S13 启用 VR1。预约页先确认时钟递增，S13、S8、S6 设为当前时刻加 10 秒并开始等待。默认运行 5 秒后回零。S12 可取消。保存前先确认外部存储区可覆盖。

## LCD snapshots

F 页第四行是独立图形区，字符快照为空。

### menu_1

```text
1 转台  12:34:56
S6  角度标定
S7  分度往复
S8  图形定位
```

### A_run

```text
A 角度  12:34:56
运行  正转  S2
目标 090度  +15
当前角度 030度
```

### B_pause

```text
B 分度  12:34:56
暂停  正转  S2
分度06 01sx01 4K
段号02  余轮01
```

### F_90

```text
F 图形  12:34:56
停止  正转  S2
菜单 090  P090

```

### menu_2

```text
2 自动  12:34:56
S6  示教回放
S7  旋钮调速
S8  预约运行
```

### C_run

```text
C 示教  12:34:56
运行  正转  S2
回放  01段  循环
存储 O  S12 停止
```

### D_run

```text
D 调速  12:34:56
运行  正转  旋钮
目标 250输出 250
估算  3.66 RPM *
```

### E_arm

```text
E 预约  12:34:56
停止  正转  S2
T  12:35:06 05sO
等待  S12 取消
```
