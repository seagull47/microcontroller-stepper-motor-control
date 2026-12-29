# 接线与相序 / Wiring and phase order

按一型板 FD51F V3.0 原理图第 4 页的信号关系重绘。以下为板上网络，外接只需核对跳帽、插座和模块方向。Disconnect power before changing connections. Use the board's 5 V motor supply.

```text
 MCU        U5 74HC14      U6 ULN2003          J8      28BYJ-48 5 V
 P2.4 ---> 5 |>o 6 -----> 1 IN1   OUT1 16 ---- 1 ---- winding 1 --+
 P2.5 ---> 3 |>o 4 -----> 2 IN2   OUT2 15 ---- 2 ---- winding 2 --+
 P2.6 ---> 1 |>o 2 -----> 3 IN3   OUT3 14 ---- 3 ---- winding 3 --+
 P2.7 ---> 9 |>o 8 -----> 4 IN4   OUT4 13 ---- 4 ---- winding 4 --+
 GND -------------------- 8 GND    COM  9 --+  5 -----------------+
                                            |  |
 5 V ---- J10 pin 1 == pin 2 ----- Vp ------+--+
```

| 模块 / Device | 信号 / Nets | 设置 / Setup |
|---|---|---|
| LCD12864, ST7920 compatible | P0.0–7 → D0–7, P4.2 RS, P4.1 RW, P3.7 EN | J16, J14 PSB high (+5 V), J22 OFF, J15 empty, VR3 contrast. Check GND/VCC against module labels |
| S6–S14 | P3.5 row S6–8, P3.6 row S9–11, S12–14 to ground | Columns left to right P3.4, P3.3, P3.2 |
| DS1302 | P4.4 CE, P2.2 I/O, P2.1 SCLK | 32.768 kHz. Local time set manually |
| AT24C02 (V2) | P5.4 SDA, P5.5 SCL | P5.4 as GPIO. Save overwrites A0H–C7H (teach) or E0H–E7H (alarm) |
| VR1 / buzzer (V2) | P1.7 ADC7 / P1.6 | J5 ADC. Keep sound off unless J7 selects SPE, never relay |
| STC-ISP | USB data cable J18 | Internal IRC 11.0592 MHz |

### 八拍表 / Half steps

| 索引 / Index | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 |
|---|---|---|---|---|---|---|---|---|
| P2 mask (hex) | 7F | 3F | BF | 9F | DF | CF | EF | 6F |
| J8 phases on | 4 | 4+3 | 3 | 3+2 | 2 | 2+1 | 1 | 1+4 |

高四位低有效，低四位保留原值。J8 第 5 脚为公共正端。正反转的物理方向取决于接线和观察面。空载先试低档，遇发热、抖动或复位应断电检查。S12 为软件停止，暂停可能保持励磁。

The MCU drives active-low phase selects. The inverter enables the corresponding sinking driver. The low nibble retains its previous state. Start unloaded at low speed. S12 is a software stop. Pause can keep coils energized. Disconnect power if the motor stalls or overheats.
