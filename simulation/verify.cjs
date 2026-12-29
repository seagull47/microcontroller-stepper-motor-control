// Host-side regression of two integrated HEX images. No serial port or file writes.
// Models only the 8051 instructions and peripherals these tests need. Timer 0
// interrupts enter between foreground iterations. Delay loops are skipped.
// This does not simulate clock cycles, pin loading, rotor motion or LCD optics.
"use strict";
const fs = require('node:fs');
const path = require('node:path');
const names = ["A","B","C","D","E","F"];
const files=["V1_STAGE","V2_AUTO"];
const read = p => fs.readFileSync(path.join(__dirname, '..', p), 'ascii');
const images = files.map(n => {
    const hex = read('hex/' + n + '.hex').trim().split(/\r?\n/);
    const map = JSON.parse(read('build/'+n+'.json'));
    for (const k of ['MAIN_LOOP', 'LCD_LONG', 'LCD_SHORT'])
        if (!map[k])
            throw Error('Missing symbol ' + k + ' for ' + n);
    return { hex, map };
});
// Minimal interpreter and pin models, separate upper internal RAM from SFRs.
const power = (variant, eeprom = new Uint8Array(256).fill(255)) => {
    const { hex, map } = images[variant], rom = new Uint8Array(65536), m = new Uint8Array(384), lcd = new Uint8Array(256), rtc = [0x56, 0x34, 0x12], phases = [], state = { g: [], adc: 144, k: 0, ee: true };
    for (const line of hex) {
        let b = line.slice(1).match(/../g).map(x => parseInt(x, 16));
        if ((b.reduce((a, b) => a + b) & 255) !== 0)
            throw Error('checksum');
        if (!b[3])
            rom.set(b.slice(4, -1), b[1] * 256 + b[2]);
    }
    let pc = 0, nstep = 0, irq = false, la = 0, active = false, cmd = 0, bits = 0, val = 0, rtcbit = 1, peak = 0, extended = false, seq = false, index = 0, stage = 0, data = 0, eeaddr = 0, inputbit = 1, rx = false, ack = false, debug = [];
    for (let i of [128, 144, 160, 176, 192, 200])
        m[i] = 255;
    m[129] = 7;
    // Start in the plausible warm-reset case of F's graphic overlay left on.
    let overlay = true, written = 0, pages = 0, prevRow = 3;
    const physical = [0x80,0x90,0x88,0x98];
    const decode = new TextDecoder('gb18030', {fatal:true});
    const row = n => {
        const off = (physical[n] & 31)*2;
        return decode.decode(lcd.slice(off, off+16));
    };
    const rows = () => physical.map((v,n)=>row(n));
    const adr = b => b < 128 ? 32 + (b >> 3) : b & 248;
    function get(i) {
        let v = m[i], k = state.k;
        if (i === 176) {
            if (k >= 6) {
                let col = 4 - (k - 6) % 3, row = Math.floor((k - 6) / 3);
                if (row === 2 || !(v & (1 << (5 + row))))
                    v &= ~(1 << col);
            }
            if (state.stop)
                v &= ~16;
        }
        if (i === 160 && active && bits >= 8 && (cmd & 1))
            v &= rtcbit ? 255 : 251;
        if (i === 200 && seq && state.ee && !inputbit)
            v &= ~16;
        return v;
    }
    function put(i, v) {
        v &= 255;
        let old = m[i];
        m[i] = v;
        if (i === 188 && v === 143 && !state.adcFail) {
            m[188] |= 16;
            m[189] = state.adc;
        }
        if (i === 192 && ((old ^ v) & 16)) {
            active = !!(v & 16);
            bits = cmd = val = 0;
            rtcbit = 1;
        }
        if (i === 160 && active && ((old ^ v) & 2)) {
            if (v & 2) {
                if (bits < 8)
                    cmd |= ((v >> 2) & 1) << bits;
                else if (!(cmd & 1) && bits < 16) {
                    val |= ((v >> 2) & 1) << (bits - 8);
                    if (bits === 15) {
                        let j = (cmd & 15) >> 1;
                        if (j === 7 || !(rtc[7] & 128))
                            rtc[j] = val;
                    }
                }
                bits++;
            }
            else if (bits >= 8 && (cmd & 1)) {
                let n = bits - 8;
                rtcbit = ((rtc[(n >> 3) % 8] ?? 0) >> (n % 8)) & 1;
            }
        }
        if (i === 200 && state.ee) {
            let sda = (v >> 4) & 1;
            if (((old ^ v) & 16) && (v & 32)) {
                seq = !sda;
                index = stage = data = 0;
                inputbit = 1;
                rx = false;
            }
            if (seq && !(old & 32) && (v & 32)) {
                if (index === 8) {
                    inputbit = rx ? 1 : 0;
                    if (!rx) {
                        if (stage === 0) {
                            if (data === 0xa1)
                                rx = true;
                            else if (data !== 0xa0)
                                throw Error('I2C device ' + data);
                        }
                        else if (stage === 1)
                            eeaddr = data;
                        else
                            eeprom[eeaddr++] = data;
                        stage++;
                    }
                    else
                        eeaddr++;
                    index = 0;
                    data = 0;
                }
                else {
                    if (rx)
                        inputbit = (eeprom[eeaddr] >> (7 - index)) & 1;
                    else
                        data = (data << 1) | sda;
                    index++;
                }
            }
            if ((old & 32) && !(v & 32))
                inputbit = 1;
        }
        // Falling enable transfers data only on writes (P4.1 = 0).
        if (i === 176 && (old & 128) && !(v & 128) && !(m[192]&2)) {
            let d = m[128];
            if (m[192] & 4) {
                if (!extended) {
                    if(variant!==5) {
                        if((overlay && !(variant===0 && m[47]===3)) || ++written>16) throw Error('Unexpected overlay or row overflow: '+[variant,prevRow,written,overlay,pc]);
                        if((la&1) && ((d>=128)!==(lcd[la-1]>=128))) throw Error('Split glyph at '+la);
                    }
                    lcd[la++ & 255] = d;
                    if (variant!==5 && written===16) row(prevRow);
                }
                else
                    state.g.push(d);
            }
            else if (d === 0x36 || d === 0x34) {
                if (extended) overlay=(d===0x36);
                extended = true;
            }
            else if (d === 0x30)
                extended = false;
            else if ((d & 128) && !extended) {
                if (variant!==5) {
                    if(pages && written!==16)throw Error('Row '+(prevRow+1)+' short: '+written);
                    prevRow=(prevRow+1)%4;
                    if (physical[prevRow]!==d)throw Error('Unexpected DDRAM address '+d);
                    written=0;
                    pages++;
                }
                la=(d&31)*2;
            }
            else if (d === 1)
                lcd.fill(32);
        }
        if (i === 160 && (v >> 4) !== (old >> 4) && (v >> 4) !== 15)
            phases.push(v >> 4);
    }
    const reg = n => (m[208] & 24) + n, ind = n => { let i = m[reg(n)]; return i >= 128 ? i + 128 : i; }, bit = b => (get(adr(b)) >> (b & 7)) & 1, setbit = (b, n) => { let i = adr(b); put(i, (m[i] & ~(1 << (b & 7))) | (n << (b & 7))); }, carry = () => m[208] >> 7, c = n => setbit(215, +n), f = () => rom[pc++], word = () => f() * 256 + f(), br = b => { let j = f(); if (b)
        pc += (j << 24) >> 24; }, push = v => { let i = ++m[129]; m[i > 127 ? i + 128 : i] = v; peak = Math.max(peak, i); }, pop = () => { let i = m[129]--; return m[i > 127 ? i + 128 : i]; }, call = n => { push(pc & 255); push(pc >> 8); pc = n; }, ret = () => pc = pop() * 256 + pop();
    // Fetch and execute a single instruction.
    function step() {
        if (++nstep > 1e8)
            throw Error('timeout');
        if (pc === map.LCD_SHORT || pc === map.LCD_LONG) {
            ret();
            return;
        }
        let o = f(), a = m[224], x, y, i, n;
        if ((o & 31) === 1 || (o & 31) === 17) {
            x = f();
            let target = (pc & 0xf800) | ((o & 224) << 3) | x;
            if (o & 16)
                call(target);
            else
                pc = target;
            return;
        }
        if (o >= 0x78 && o <= 0x7f) {
            m[reg(o & 7)] = f();
            return;
        }
        if (o >= 0xf8) {
            m[reg(o & 7)] = a;
            return;
        }
        if (o >= 0xe8 && o <= 0xef) {
            m[224] = m[reg(o & 7)];
            return;
        }
        if (o >= 0xd8 && o <= 0xdf) {
            i = reg(o & 7);
            br(--m[i] !== 0);
            return;
        }
        if (o >= 8 && o <= 15) {
            i = reg(o & 7);
            m[i] = (m[i] + 1) & 255;
            return;
        }
        if (o >= 24 && o <= 31) {
            i = reg(o & 7);
            m[i]--;
            return;
        }
        if (o >= 0xb8 && o <= 0xbf) {
            x = m[reg(o & 7)];
            y = f();
            c(x < y);
            br(x !== y);
            return;
        }
        if (o >= 0x88 && o <= 0x8f) {
            put(f(), m[reg(o & 7)]);
            return;
        }
        if (o >= 0xa8 && o <= 0xaf) {
            m[reg(o & 7)] = get(f());
            return;
        }
        if ([2, 3, 4, 5, 6, 9].includes(o >> 4) && (o & 15) >= 4) {
            let q = o & 15;
            x = q === 4 ? f() : q === 5 ? get(f()) : q < 8 ? m[ind(q & 1)] : m[reg(q & 7)];
            switch (o >> 4) {
                case 2:
                case 3:
                    y = a + x + ((o >> 4) === 3 ? carry() : 0);
                    c(y > 255);
                    m[224] = y;
                    return;
                case 4:
                    m[224] |= x;
                    return;
                case 5:
                    m[224] &= x;
                    return;
                case 6:
                    m[224] ^= x;
                    return;
                case 9:
                    y = a - x - carry();
                    c(y < 0);
                    m[224] = y;
                    return;
            }
        }
        switch (o) {
            case 0: break;
            case 2:
                pc = word();
                break;
            case 0x12:
                call(word());
                break;
            case 0x22:
                ret();
                break;
            case 0x32:
                ret();
                irq = false;
                break;
            case 0xc0:
                push(get(f()));
                break;
            case 0xd0:
                i = f();
                put(i, pop());
                break;
            case 0xc2:
            case 0xd2:
                setbit(f(), o === 0xd2 ? 1 : 0);
                break;
            case 0x92:
                setbit(f(), carry());
                break;
            case 0xa2:
                c(bit(f()));
                break;
            case 0xb2:
                i = f();
                setbit(i, 1 - bit(i));
                break;
            case 0xc3:
                c(false);
                break;
            case 0xd3:
                c(true);
                break;
            case 0x75:
                i = f();
                put(i, f());
                break;
            case 0x74:
                m[224] = f();
                break;
            case 0x85:
                i = f();
                put(f(), get(i));
                break;
            case 0xf5:
                put(f(), a);
                break;
            case 0xf6:
            case 0xf7:
                m[ind(o & 1)] = a;
                break;
            case 0x76:
                m[ind(0)] = f();
                break;
            case 6:
                m[ind(0)]++;
                break;
            case 0x16:
                m[ind(0)]--;
                break;
            case 0xe5:
                m[224] = get(f());
                break;
            case 0xe6:
            case 0xe7:
                m[224] = m[ind(o & 1)];
                break;
            case 0x86:
                put(f(), m[ind(0)]);
                break;
            case 0xa6:
                m[ind(0)] = get(f());
                break;
            case 0x90:
                x = word();
                m[130] = x;
                m[131] = x >> 8;
                break;
            case 0x93:
                m[224] = rom[((m[131] << 8) + m[130] + a) & 65535];
                break;
            case 0xa3:
                m[130]++;
                if (!m[130])
                    m[131]++;
                break;
            case 0x43:
                i = f();
                put(i, m[i] | f());
                break;
            case 0x52:
                i = f();
                put(i, m[i] & a);
                break;
            case 0x53:
                i = f();
                put(i, m[i] & f());
                break;
            case 0xe4:
                m[224] = 0;
                break;
            case 0xf4:
                m[224] = ~a;
                break;
            case 0xc4:
                m[224] = (a >> 4) | (a << 4);
                break;
            case 0x13:
                n = carry();
                c(a & 1);
                m[224] = (a >> 1) | (n << 7);
                break;
            case 0x33:
                n = carry();
                c(a >> 7);
                m[224] = (a << 1) | n;
                break;
            case 3:
                m[224] = (a >> 1) | (a << 7);
                break;
            case 35:
                m[224] = (a << 1) | (a >> 7);
                break;
            case 4:
                m[224]++;
                break;
            case 5:
                i = f();
                m[i]++;
                break;
            case 0x15:
                i = f();
                m[i]--;
                break;
            case 0x14:
                m[224]--;
                break;
            case 0xa4:
                x = a * m[240];
                m[224] = x;
                m[240] = x >> 8;
                c(false);
                break;
            case 0x84:
                x = m[240];
                m[224] = Math.floor(a / x);
                m[240] = a % x;
                c(false);
                break;
            case 0x20:
            case 0x30:
            case 0x10:
                i = f();
                x = bit(i);
                if (o === 16 && x)
                    setbit(i, 0);
                br(o === 48 ? !x : x);
                break;
            case 0x80:
                br(true);
                break;
            case 0x40:
                br(carry());
                break;
            case 0x50:
                br(!carry());
                break;
            case 0x60:
                br(!a);
                break;
            case 0x70:
                br(a);
                break;
            case 0xb4:
            case 0xb5:
                x = o === 0xb4 ? f() : get(f());
                c(a < x);
                br(a !== x);
                break;
            case 0xd5:
                i = f();
                m[i]--;
                br(m[i] !== 0);
                break;
            default: throw Error('opcode ' + o.toString(16) + ' at ' + (pc - 1).toString(16));
        }
    }
    function until() { let n = 0; do {
        step();
        if (++n > 300000)
            throw Error('loop ' + pc.toString(16));
    } while (pc !== map.MAIN_LOOP); }
    // Inject one timer interrupt every model millisecond.
    function ms(n) { for (let i = 0; i < n; i++) {
        if ((m[168] & 130) === 130 && (m[136] & 16)) {
            irq = true;
            call(11);
        }
        else
            throw Error("interrupt disabled");
        until();
        do {
            until();
        } while (m[32] & 3);
    } }
    const press = n => { state.k = n; ms(20); state.k = 0; ms(20); }, position = () => m[53] + (m[54] << 8) + (m[55] << 16) + (m[56] << 24), line = i => String.fromCharCode(...lcd.slice(i, i + 16)), stat = () => [line(0), line(32), position(), m[48], m[70], peak, nstep], check = (b, s) => { if (!b)
        throw Error(s + ' ' + JSON.stringify(stat())); };
    until();
    until();
    return { m, rtc, press, ms, state, eeprom, stat, check, position, line, rows, phases, bit };
};
function boot(i,eeprom){
    const u=power([0,0,1,1,1,0][i],eeprom);
    u.press([6,7,6,7,8,8][i]);
    u.check(u.rows()[0][0]===names[i] && !u.m[48],'menu wrong');
    return u;
}
const common = ({ press, ms, rtc, stat, m, position, check, state, phases, bit }) => {
    check(m[48] === 0 && stat()[0].includes('12:34:56'), 'boot');
    press(6);
    ms(160);
    check(position() > 0, 'start');
    press(10);
    check(m[50] === 3, 'up');
    press(9);
    check(m[50] === 2, 'down');
    press(7);
    ms(550);
    let p = position();
    ms(200);
    check(position() < p, 'reverse');
    press(12);
    p = position();
    ms(100);
    check(position() === p && !m[48] && m[160] >> 4 === 15, 'stop');
    press(8);
    ms(1700);
    check(!position() && !m[48], 'neg home');
    press(6);
    ms(210);
    press(8);
    ms(1900);
    check(!position() && !m[48], 'pos home');
    press(11);
    press(10);
    press(11);
    press(9);
    press(11);
    press(10);
    press(13);
    ms(100);
    check(stat()[0].includes('13:33:57'), 'rtc ' + rtc);
    press(11);
    press(10);
    press(14);
    check(rtc[2] === 0x13, 'cancel');
    state.k = 6;
    ms(45);
    state.stop = true;
    ms(30);
    check(!m[48], 'preempt');
    state.stop = false;
    ms(50);
    check(!m[48], 'no restart');
    state.k = 0;
    ms(30);
    check(new Set(phases).size === 8, 'phase count');
    return 'PASS';
};
const specific = [
    // A_angle_12864
    ({ press, ms, stat, m, check, position, rows }) => { press(10); press(10); press(10); press(13); press(6); ms(5500); check(position() === 1024 && !m[48] && rows()[3].includes('090'), '90 degree'); press(7); press(6); ms(5600); check(position() === 0, 'back'); press(13); press(14); check(m[81] === 4, '1k'); press(10); check(m[80] === 1, 'adjust'); press(13); press(13); press(14); press(10); press(6); ms(3500); check(position() === -259, '-91'); press(13); press(13); press(14); check(position() === 0, 'zero'); return stat(); },
    // B_index_12864
    ({ press, ms, stat, m, check, position, bit }) => { for (let t = 0; t < 3; t++)
        press(10); press(13); for (let t = 0; t < 6; t++)
        press(10); press(6); ms(400); press(13); let p = position(); ms(600); check(position() === p && bit(6), 'pause idx'); press(13); ms(39000); check(position() === 4096 && !m[48] && !bit(8), 'closed'); press(13); press(6); ms(6000); check(position() === 4096 && !m[48] && !bit(8), 'swing'); press(6); ms(220); press(12); p = position(); ms(2000); check(p === position(), 'halt auto'); return stat(); },
    // C_teach_12864
    ({ press, ms, stat, m, check, position, eeprom, bit }) => { press(13); press(6); ms(720); press(12); let a = position(); ms(560); press(7); press(10); press(6); ms(290); press(12); let b = position(); check(a > b && m[34] === 2, 'record'); press(8); check(m[41] === 79, 'store ' + eeprom.slice(160, 168)); press(13); press(14); ms(600); press(6); let p = position(); ms(900); check(position() === p && bit(6), 'pause play'); press(6); ms(5000); check(position() === b && !m[70] && !m[48], 'replay'); let u = boot(2, eeprom); u.check(u.m[34] === 2, 'restore'); u.press(14); u.ms(4800); u.check(u.position() === b, 'repeat after boot'); eeprom[162] ^= 1; u = boot(2, eeprom); u.check(u.m[34] === 0, 'checksum'); return [stat(), a, b]; },
    // D_dial_12864
    ({ press, ms, state, stat, m, check, position, line, bit }) => { press(13); state.adc = 255; ms(140); check(m[52] === 250, 'max speed'); press(6); ms(1170); check(m[51] === 250, 'accel'); press(7); ms(400); check(!bit(2), 'no immediate change'); ms(580); check(bit(2), 'flip'); state.adc = 0; ms(1300); check(m[51] === 40, 'min speed'); press(14); check(!bit(150), 'beep'); ms(80); check(bit(150), 'beep off'); state.adcFail = true; ms(180); check(stat()[0].includes('12:34:56')&&line(16).includes('ERR'), 'timeout'); press(12); return stat(); },
    // E_alarm_12864
    ({ press, ms, stat, m, check, position, rtc, eeprom }) => { press(10); press(7); press(13); press(10); press(13); press(10); press(13); press(10); press(7); check(m[94] === 79, 'write ' + eeprom.slice(224, 232)); press(6); rtc.splice(0, 3, 1, 1, 1); ms(300); check(m[70] === 3 && position() < 0, 'armed'); ms(12200); check(!position() && !m[70] && !m[48], 'one shot'); let u = boot(4, eeprom); u.check(u.m[85] === 1 && u.m[86] === 1 && u.m[87] === 1 && u.m[50] === 3 && u.bit(2) && !u.m[70], 'EEPROM boot'); eeprom[226] ^= 1; u = boot(4, eeprom); u.check(!u.m[85] && u.m[50] === 2, 'invalid'); return [stat(), eeprom.slice(224, 232)]; },
    // F_panel
    ({ press, ms, stat, m, check, position, line }) => { press(10); press(10); press(10); press(13); press(6); ms(6000); check(position() === 1024 && line(16).includes('090'), 'panel 90'); press(13); press(6); ms(10200); check(position() === 3072 && line(16).includes('270'), 'panel 180'); press(14); check(!position(), 'zero'); return [stat(), line(16)]; }
];
names.forEach((name, i) => { common(boot(i)); specific[i](boot(i)); console.log('PASS  ' + name + '   base and application'); });
// A: the settings page and the LCD must agree with the number of output steps.
{
    const a = boot(0);
    for (let j = 0; j < 3; j++)
        a.press(10);
    a.press(13);
    for (let j = 0; j < 19; j++)
        a.press(10);
    a.press(6);
    a.ms(19000);
    a.check(a.position() === 4096 && a.m[48] === 0 && a.rows()[3].includes('000'), 'A 360');
    a.press(13);
    a.press(14);
    a.press(13);
    a.press(13);
    a.press(6);
    a.ms(5600);
    a.check(a.position() === 1024 && a.m[48] === 0, 'A 1024');
}
// B: sweep every station count and both common ratios. Check each leg.
for (const rev of [1024, 4096]) {
    for (let n = 1; n <= 12; n++) {
        const b = boot(1);
        for (let t = 0; t < 3; t++)
            b.press(10);
        b.press(13);
        for (let i = 0; i < Math.abs(n - 6); i++)
            b.press(n < 6 ? 9 : 10);
        if (rev === 1024) {
            for (let i = 0; i < 3; i++)
                b.press(14);
            b.press(9);
        }
        b.press(6);
        let seen = 0;
        let dwell = 0;
        for (let t = 0; t < 50000; t++) {
            b.ms(1);
            if (b.m[76])
                dwell++;
            else if (dwell) {
                b.check(dwell === 1000, 'B 1s wait: ' + dwell);
                dwell = 0;
            }
            if (!b.m[48] && b.m[89] > seen) {
                ++seen;
                b.check(b.position() === Math.floor(rev * seen / n), 'B station ' + seen + '/' + n);
            }
            if (!b.bit(8))
                break;
        }
        b.check(seen === n && b.position() === rev && !b.bit(8), 'B sweep ' + rev + ' ' + n);
    }
}
// C: capacity, looping, missing AT24C02, stop, no restart.
{
    const t = boot(2);
    t.press(13);
    for (let i = 0; i < 9; i++) {
        t.press(6);
        t.ms(160);
        if(i<8)t.press(12);
    }
    t.check(t.m[34] === 8 && !t.m[48], 'C eight segments');
    t.state.ee = false;
    t.press(8);
    t.check(t.m[41] === 69, 'C no ACK');
    t.state.ee = true;
    t.press(8);
    t.press(14);
    t.press(13);
    t.press(14);
    t.ms(7000);
    t.check(t.m[70] >= 2 && t.bit(8), 'C loop');
    t.press(12);
    let before = t.position();
    t.ms(1800);
    t.check(t.position() === before && !t.m[70], 'C stop');
}
// E: +10 s rolls over at midnight. The appointment is not recurrent.
{
    const q = boot(4);
    q.rtc.splice(0, 3, 0x55, 0x59, 0x23);
    q.ms(120);
    q.press(13);
    q.press(8);
    q.check(q.rows()[2].includes('00:00:05'), 'E midnight');
    q.press(6);
    q.rtc.splice(0, 3, 5, 0, 0);
    q.ms(120);
    q.check(q.m[70] === 3, 'E trigger');
    let time = q.m[63] + (50 - q.m[76]) * 100;
    q.ms(4999 - time);
    q.check(q.m[70] === 3, 'E early return');
    q.ms(1);
    q.check(q.m[70] === 0 && q.m[48] === 2, 'E 5 s');
    q.ms(6000);
    q.check(!q.position() && !q.m[48], 'E done');
    q.press(13);
    q.press(6);
    q.press(12);
    q.ms(180);
    q.check(!q.m[70] && !q.m[48], 'E disarm');
}
// F: GDRAM write stream, not the actual LCD optics.
{
    const f = boot(5);
    for (let i = 0; i < 3; i++)
        f.press(10);
    f.press(13);
    f.press(6);
    f.ms(5500);
    const band = f.state.g.slice(-48);
    f.check(band.length === 48 && band.every((v, i) => v === (i % 16 < 4 ? 255 : 0)), 'F 32 px');
}
console.log('PASS  A 360 / B 24 divisions and 1 s dwell / C capacity, loop, NACK / E midnight + duration / F 32 px');

// Decode the bytes recorded at the LCD port, in physical top-to-bottom order.
// These are controller-level snapshots and do not represent optical tests.
const shots={};
function snap(key,unit,must) {
    const data=unit.rows();
    for (let i=0;i<must.length;i++) {
        if (must[i] && !data[i].includes(must[i]))
            throw Error(key+' '+JSON.stringify(data)+' missing '+must[i]);
    }
    shots[key]=data;
}
const titles=['A 角度','B 分度','C 示教','D 调速','E 预约','F 图形'];
for(let i=0;i<6;i++){
    const k=names[i][0], a=boot(i);
    snap(k+'_idle',a,[titles[i],'停止  正转  S2']);
    a.press(11);a.press(11);
    snap(k+'_clock',a,['调时  M']);
    a.press(14); a.rtc[0]=0x80; a.ms(130);
    snap(k+'_invalid',a,['--:--:--']);
    a.rtc[0]=0x56;a.ms(130);
    a.press(7);a.press(6);a.ms(120);
    snap(k+'_reverse',a,['12:34:56','运行  反转  S2']);
    a.press(8);
    snap(k+'_home',a,['12:34:56','回零  正转  S2']);
    a.press(12);
    snap(k+'_stop',a,['12:34:56','停止']);
}
{
    const a=boot(0);a.press(13);a.press(6);a.ms(4100);
    snap('A_run',a,['A 角度','运行','目标 090度  +15','当前角度']);
    a.ms(10900);a.press(14);a.press(10);
    snap('A_fine',a,['','停止','目标 091度  +01','090度']);
    a.press(13);a.press(14);
    snap('A_cal',a,['','','标定  1024拍每圈','000度']);
}
{
    const b=boot(1);b.press(13);
    ['等分','停留','轮数','拍数'].forEach(field=>{
        snap('B_'+field,b,['','','分度06 01sx01 4K',field]);b.press(14);
    });
    b.press(6);b.ms(9200);
    snap('B_wait',b,['B 分度','停留','分度06','段号01  余轮01']);
    b.ms(1500);
    snap('B_run',b,['B 分度','运行','分度06','段号02  余轮01']);
    b.press(13);
    snap('B_pause',b,['','暂停','','段号02']);
    b.press(12);b.press(13);
    snap('B_swing',b,['','停止','往复','等分']);
}
{
    const c=boot(2);c.press(13);c.press(6);c.ms(450);c.press(12);c.ms(400);
    c.press(7);c.press(6);c.ms(300);c.press(12);c.press(14);
    snap('C_dirty',c,['','停止','录制  02段  循环','存储 *']);
    c.press(8);
    snap('C_save',c,['','停止','录制  02段  循环','存储 O']);
    c.press(13);c.press(14);c.ms(350);
    snap('C_run',c,['C 示教','运行','回放  01段  循环','存储 O']);
    c.press(6);
    snap('C_pause',c,['','暂停','回放','存储 O']);
    c.press(12);c.press(13);c.press(6);c.ms(160);c.press(12);c.ms(25700);
    c.check(c.m[36]===255,'C saturate wait');
    c.state.ee=false;c.press(8);
    snap('C_error',c,['','停止','录制  01段  单次','存储 E']);
}
{
    const d=boot(3);d.state.adc=255;d.press(13);d.press(14);d.press(6);d.ms(1400);
    snap('D_run',d,['D 调速','旋钮','目标 250输出 250','估算  3.66 RPM *']);
    d.state.adcFail=true;d.ms(160);
    snap('D_error',d,['','旋钮','ADC ERR 降至 040']);
    d.press(12);d.press(13);
    snap('D_key',d,['','S2','目标 083输出 000','0.00 RPM']);
}
{
    const e=boot(4);e.press(13);e.press(8);
    snap('E_set',e,['12:34:56','停止','H  12:35:06 05s*','设置']);
    e.press(7);e.press(6);
    snap('E_arm',e,['12:34:56','停止','T  12:35:06 05sO','等待']);
    e.rtc.splice(0,3,6,0x35,0x12);e.ms(210);
    snap('E_run',e,['12:35:06','运行','T  12:35:06 05sO','定时']);
    e.press(12);
    snap('E_off',e,['12:35:06','停止','','手动']);
}
{
    const f=boot(5);f.press(13);f.press(6);f.ms(14600);
    snap('F_90',f,['12:34:56','停止','菜单 090  P090']);
    f.check(f.state.g.slice(-48).every((v,i)=>v===(i%16<4?255:0)),'F quarter');
}
// Switch pages on a single boot, without replacing the loaded HEX.
for (let i=0;i<2;i++){
    const u=power(i);
    snap('menu_'+(i+1),u,[i?'2 自动':'1 转台','S6','S7','S8']);
    for(const key of [9,10,11,12,13,14])u.press(key);
    u.check(u.m[47]===0 && !u.m[48] && !u.position(),'menu must not run');
    for(const key of [6,7,8,8,6,7]){
        u.press(key);
        u.check(u.m[47]===key-5 && !u.m[48],'wrong entry');
        u.press(6);u.ms(270);u.press(12);
        u.check(u.m[47]===key-5 && !u.m[48] && (u.m[160]&240)===240,'stop, keep page');
        u.press(12);
        u.check(!u.m[47] && !u.m[70] && u.rows()[0].startsWith(String(i+1)),'menu return');
    }
    console.log('PASS menu, release, stop, repeated switch V'+(i+1));
}
{
    const a=power(0);
    for(const k of [6,10,10,10,13,13,14,10,12,7,13,6])a.press(k);
    a.ms(13500);
    a.check(!a.m[48]&&!a.bit(8)&&a.position()===1025,'shared 1025 calibration / 6');
    a.press(12);a.press(8);a.press(13);a.press(6);a.ms(2200);
    a.check(a.position()===1281 && a.rows()[2].includes('P090'),'shared 1025 graphics');
    a.press(12);a.press(6);a.press(8);a.ms(12000);
    a.check(!a.position() && !a.m[48] && a.rows()[3].includes('000'),'shared home');
    console.log('PASS A -> B -> F -> A, custom calibration and shared position');
}
{
    const t=power(1);
    t.press(6);t.press(13);t.press(6);t.ms(720);t.press(12);
    t.press(7);t.press(6);t.ms(220);t.press(12);
    let end=t.position();
    t.press(8);t.press(13);t.press(12);
    const recorded=t.eeprom.slice(160,200);
    t.press(7);t.press(13);t.state.adc=255;t.ms(200);t.press(14);t.press(12);
    t.check(!t.bit(11)&&t.bit(150)&&t.m[52]===83,'leave knob mode');
    t.press(8);t.press(13);t.press(8);t.press(7);t.press(6);
    t.check(t.m[70]===2&&t.m[94]===79,'save and arm');
    t.press(12);t.press(12);t.rtc.splice(0,3,6,0x35,0x12);t.ms(500);
    t.check(!t.m[47]&&!t.m[48]&&t.position()===end,'cancel then menu');
    t.check(recorded.every((b,k)=>b===t.eeprom[160+k]),'saved track intact');
    t.press(6);t.press(14);t.ms(4500);
    t.check(t.position()===end&&t.m[34]===2&&!t.m[70],'RAM survived');
    const alarm=t.eeprom.slice(224,232);
    t.press(13);t.press(6);t.ms(1000);t.press(12);t.press(8);
    t.check(alarm.every((b,k)=>b===t.eeprom[224+k]),'alarm intact after new clip');
    const r=power(1,t.eeprom);
    r.check(!r.m[47]&&!r.m[48]&&r.m[34]===1&&r.m[41]===79&&r.m[94]===79,'both saved and safe reboot');
    console.log('PASS C -> D -> E -> C, both EEPROM regions, RAM, disarm, restart');
}
// Rehearse each printed card from a fresh boot, with no intervening reset.
{
    const a = power(0), keys = (...seq) => seq.forEach(a.press);
    keys(6,10,10,10,13,6); a.ms(5500);
    a.check(a.position()===1024 && !a.m[48],'card 1 target');
    keys(8); a.ms(9000);
    a.check(!a.position() && !a.m[48],'card 1 home');
    keys(12,7,13,6); a.ms(3900); keys(13);
    a.check(a.bit(6),'card 1 dwell pause');
    keys(13); a.ms(1800); keys(12,12,8,14);
    if(a.bit(2)) keys(7);
    keys(13,6); a.ms(5500);
    a.check(a.rows()[2].includes('P090'),'card 1 quarter');
    keys(13,6); a.ms(9600);
    a.check(a.rows()[2].includes('P270'),'card 1 three quarters');
    keys(8); a.ms(25500);
    a.check(!a.position() && !a.m[48],'card 1 final home');
    console.log('PASS V1 printed demonstration sequence');
}
{
    const t = power(1), keys = (...seq) => seq.forEach(t.press);
    keys(6,13,6); t.ms(2000); keys(12); t.ms(1000);
    keys(7,6); t.ms(1000); keys(12);
    const last = t.position();
    keys(13,14); t.ms(800); keys(6); t.ms(300); keys(6); t.ms(6000);
    t.check(t.position()===last && !t.m[70] && t.m[34]===2,'card 2 replay');
    keys(12,7,13); t.state.adc=0; t.ms(200); keys(6);
    t.state.adc=255; t.ms(1100);
    t.check(t.m[51]===250,'card 2 speed');
    keys(7); t.ms(2200); keys(12,12,8,8); t.ms(5500);
    t.check(!t.position() && !t.m[48] && t.m[47]===3,'card 2 home');
    keys(13,8,6); t.check(t.m[70]===2,'card 2 wait');
    t.rtc.splice(0,3,0x06,0x35,0x12); t.ms(500);
    t.check(t.m[70]===3 && t.position()!==0,'card 2 trigger');
    t.ms(10000); t.check(!t.position() && !t.m[48] && !t.m[70],'card 2 return');
    console.log('PASS V2 printed demonstration sequence');
}
console.log('PASS  '+Object.keys(shots).length+' LCD snapshots, Chinese text, page transitions, alignment and cold/warm start protocol');
if(process.argv.includes('--screens'))console.log(JSON.stringify(shots));
