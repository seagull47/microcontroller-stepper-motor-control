# Host instruction model / 主机指令模型

Run from the repository root after assembling both images.

```sh
node simulation/verify.cjs
node simulation/verify.cjs --screens
```

The second command appends one JSON line of LCD text. The model uses the HEX files and symbol maps in build/. It verifies Intel HEX checksums, emulates the used 8051 instruction subset and injects Timer 0 interrupts between foreground iterations. Key presses use 20 ms down and 20 ms up. The RTC, ADC, EEPROM and LCD are modeled. Delay loops are skipped.

测试代码不访问串口，时钟数据按用例注入。液晶快照是字符写入结果，图形另查显存。脚本覆盖两版，需同时生成两套 HEX 与符号文件。没有模拟机械负载、失步、模拟电气特性或真实指令周期。
