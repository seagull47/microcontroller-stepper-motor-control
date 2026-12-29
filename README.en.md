# 8051 stepper motor controller

[中文](README.md) · [Wiring](hardware/README.md) · [Demo and flowchart](docs/demo.md) · [Test evidence](docs/results.md)

An open-loop turntable for the FD51F V3.0 Type 1 board, IAP15F2K61S2 MCU, 5 V 28BYJ-48 motor and LCD12864. Both firmware images are 8051 assembly. Flash one at a time.

| Entry | S6 | S7 | S8 |
|---|---|---|---|
| [V1_STAGE](src/V1_STAGE.a51) | Relative angle and calibration | Indexing and reciprocation | Graphical positioning |
| [V2_AUTO](src/V2_AUTO.a51) | Teach and replay | Dial speed control | Scheduled motion |

Course task 15 required keypad operation, start/stop, reversal, speed changes, return to zero, state display and an adjustable Beijing clock. My focus was V1 design, board trials and presentation, including scheduling, half-stepping, calibration, remainder distribution and the position bar. My teammate presented V2, including input, LCD communication, clock and automation. Shared modules are team work.

## Architecture

```mermaid
flowchart TB
  K["S6–S14 · Keypad"] --> UI["Foreground · 按键 / 菜单"]
  RTC["DS1302 · Clock"] <--> UI
  UI --> A["V1 · 定位 / 分度 / 图形"]
  UI --> B["V2 · 示教 / 调速 / 预约"]
  ADC["VR1 / ADC7"] --> B
  B <--> EE["AT24C02"]
  A --> M["运动状态 · Motion state"]
  B --> M
  T["Timer 0 · 1 ms"] --> I["ISR · 斜坡 / 速度累加 / 换相"]
  M <--> I
  I --> P["P2.4–7 → 74HC14 → ULN2003"]
  P --> O["28BYJ-48 · 5 V"]
  M --> L["前台刷新 · LCD12864"]
  UI --> L
```

Enhanced Timer 0 mode 0 uses 1T auto-reload at 11.0592 MHz. D4CDH gives 11059 counts per tick (about 1 ms). Each interrupt adds the requested instantaneous rate to an accumulator. At 1000 it subtracts 1000 and advances one half-step. The foreground handles key and display requests every 5 and 100 ticks respectively.

The rates are 56, 83, 125, 167 and 250 half-steps/s. Motion starts at 40 and ramps by one unit every 4 ms. Continuous reversal slows first. Traverse `7F 3F BF 9F DF CF EF 6F` forward or backward. P2.4–7 drive a 74HC14 and ULN2003 with active-low selects.

At the default 4096 counts/revolution, 90° takes 1024 counts. Indexing carries the division remainder across stops. Homing cancels signed travel across turns. The bar wraps every turn. No encoder detects missed steps.

## Build and run

Tested with Python 3.11 and Node.js 24, standard libraries only. These are host tools.

```sh
python tools/assemble.py
node simulation/verify.cjs
```

On Windows set `KEIL_C51_BIN` to the directory containing A51.EXE and run `build.cmd`. It checks every byte against the Keil listing when A51 is available, otherwise it skips that check. The µVision files in `src/` use 80C51FA as a project placeholder.

Both A51 runs returned zero errors and warnings. The original evaluation BL51 linker failed with L250 above 2 KiB. A project-specific assembler emits Intel HEX from absolute source. Both rebuilt files matched the archived originals. The host model passed motion checks and 62 LCD snapshots. No cycle-accurate Keil simulation was performed. V1 board trials were reported satisfactory without quantified angle or speed measurements. Full V2 board acceptance is unconfirmed.

Power off before wiring J8, J10 (5 V), J16 (parallel LCD), J14 (high) and J22 (off). Use USB J18 and STC-ISP. Verify the actual MCU, 11.0592 MHz internal clock and P5.4 as GPIO. Select `hex/V1_STAGE.hex` or `hex/V2_AUTO.hex` and power cycle when prompted. Start unloaded. S6–S8 select pages. In manual mode use S6 to run, S7 to reverse, S8 to return, S9/S10 for speed and S11 for clock editing. S12 stops first and returns to the menu when idle.

[Rights notice](NOTICE.md) · No open-source license granted.
