; DS1302 three-wire bus, least significant bit first. A is the transfer byte.
RTC_BEGIN:
    CLR RTC_CLK
    SETB RTC_IO
    SETB RTC_CE
    NOP
    NOP
    NOP
    RET
RTC_TX:
    MOV R7,#8
RTC_TX_BIT:
    RRC A
    MOV RTC_IO,C
    NOP
    SETB RTC_CLK
    NOP
    NOP
    CLR RTC_CLK
    NOP
    DJNZ R7,RTC_TX_BIT
    RET
RTC_RX:
    SETB RTC_IO
    MOV R7,#8
RTC_RX_BIT:
    NOP
    MOV C,RTC_IO
    RRC A
    SETB RTC_CLK
    NOP
    NOP
    CLR RTC_CLK
    NOP
    DJNZ R7,RTC_RX_BIT
    RET
RTC_READ_TIME:
    LCALL RTC_BEGIN
    MOV A,#0BFH            ; clock burst read: seconds, minutes, hours
    LCALL RTC_TX
    LCALL RTC_RX
    MOV NOWS,A
    LCALL RTC_RX
    MOV NOWM,A
    LCALL RTC_RX
    MOV NOWH,A
    CLR RTC_CE
    ; Reject CH=1, old 12-hour format, floating bus and malformed BCD.
    MOV R0,#NOWH
    MOV R2,#24
RTC_VALIDATE:
    MOV A,@R0
    ANL A,#0FH
    CLR C
    SUBB A,#10
    JNC RTC_INVALID
    MOV A,@R0
    SWAP A
    ANL A,#0FH
    MOV B,#10
    MUL AB
    MOV R3,A
    MOV A,@R0
    ANL A,#0FH
    ADD A,R3
    MOV @R0,A
    CLR C
    SUBB A,R2
    JNC RTC_INVALID
    MOV R2,#60
    INC R0
    CJNE R0,#43H,RTC_VALIDATE
    SETB TIME_OK
    RET
RTC_INVALID:
    CLR TIME_OK
    MOV NOWH,#0
    MOV NOWM,#0
    MOV NOWS,#0
    RET
; Write register address A with value R5. Foreground only.
RTC_WRITE:
    LCALL RTC_BEGIN
    LCALL RTC_TX
    MOV A,R5
    LCALL RTC_TX
    CLR RTC_CE
    SETB RTC_IO
    RET
BIN_TO_BCD:
    MOV B,#10
    DIV AB
    SWAP A
    ORL A,B
    MOV R5,A
    RET
RTC_SAVE:
    MOV A,#8EH             ; clear write protection
    MOV R5,#0
    LCALL RTC_WRITE
    MOV A,#80H             ; halt oscillator while committing fields
    MOV R5,#80H
    LCALL RTC_WRITE
    MOV A,EDH
    LCALL BIN_TO_BCD
    MOV A,#84H
    LCALL RTC_WRITE
    MOV A,EDM
    LCALL BIN_TO_BCD
    MOV A,#82H
    LCALL RTC_WRITE
    MOV A,EDS
    LCALL BIN_TO_BCD
    MOV A,#80H             ; final seconds write also clears CH
    LCALL RTC_WRITE
    MOV A,#8EH
    MOV R5,#80H
    LJMP RTC_WRITE
