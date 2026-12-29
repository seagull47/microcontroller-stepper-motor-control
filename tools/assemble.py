"""PC build tool for this project's absolute 8051 assembly subset.
Two independent passes over .a51/.inc. No object/library input.
Optional comparison against the separately generated Keil A51 listing.
"""
from pathlib import Path
import re, sys, json
ROOT = Path(__file__).resolve().parents[1]
SRC, BUILD, HEX = (ROOT/k for k in ('src','build','hex'))
for folder in [BUILD, HEX]: folder.mkdir(exist_ok=True)
SFR = dict(P0=128,SP=129,DPL=130,DPH=131,TMOD=137,TL0=138,TH0=140,
           P1=144,P2=160,P3=176,PSW=208,ACC=224,B=240,
           ET0=169,EA=175,TF0=141,TR0=140)
def lines(file):
    for n,line in enumerate((SRC/file).read_text('ascii').splitlines(),1):
        s=line.split(';')[0].strip()
        if s.startswith('$INCLUDE'):
            yield from lines(re.fullmatch(r'\$INCLUDE \((\w+\.inc)\)',s)[1])
        elif s: yield f'{file}:{n}',s

def assemble(name):
    symbols=SFR.copy()
    def val(t):
        t=t.lstrip('#')
        if t=='$':return pc
        if t.isdigit():return int(t)
        if re.fullmatch(r'[0-9][A-F0-9]*H',t):return int(t[:-1],16)
        if ' MOD ' in t:
            a,b=t.split(' MOD ');return val(a)%val(b)
        if '.' in t:
            base,bit=t.split('.');return val(base)+int(bit)
        if first and t not in symbols:return 0
        return symbols[t]
    def reg(t):
        return int(t[1]) if re.fullmatch(r'R[0-7]',t) else None
    def form(t):
        if reg(t)!=None:return 8+reg(t),[]
        if t in ('@R0','@R1'):return 6+int(t[2]),[]
        return (4 if t.startswith('#') else 5),[val(t)]
    def rel(t,length):
        if first:return 0
        delta=val(t)-pc-length
        if not -128<=delta<=127:raise ValueError('relative jump out of range')
        return delta&255
    def encode(op,args):
        a,b,d=(args+['','',''])[:3]
        if op=='DB':
            out=[]
            for v in args:
                out+=list(v[1:-1].encode('ascii')) if v.startswith("'") else [val(v)]
            return out
        simple={'NOP':0,'RET':0x22,'RETI':0x32,'MOVC A,@A+DPTR':0x93,'DIV AB':0x84,
                'MUL AB':0xa4,'INC DPTR':0xa3,'RLC A':0x33,'RL A':0x23,'RR A':3,
                'RRC A':0x13,'SWAP A':0xc4,'CLR A':0xe4,'CPL A':0xf4,
                'SETB C':0xd3,'CLR C':0xc3,'CPL C':0xb3}
        key=(op+' '+','.join(args)).strip()
        if key in simple:return [simple[key]]
        if op in ('LJMP','LCALL') or (op=='MOV' and a=='DPTR'):
            target=val(b if op=='MOV' else a)
            return [{'LJMP':2,'LCALL':18,'MOV':144}[op],target>>8,target&255]
        single=dict(PUSH=192,POP=208,SETB=210,CLR=194,CPL=178)
        if op in single:return [single[op],val(a)]
        br=dict(SJMP=128,JC=64,JNC=80,JZ=96,JNZ=112)
        if op in br:return [br[op],rel(a,2)]
        if op in ('JBC','JB','JNB'):
            return [dict(JBC=16,JB=32,JNB=48)[op],val(a),rel(b,3)]
        if op=='DJNZ':
            return [0xd8+reg(a),rel(b,2)] if reg(a)!=None else [0xd5,val(a),rel(b,3)]
        if op=='CJNE':
            return [0xb0+form(b if a=='A' else a)[0],val(b),rel(d,3)]
        if op in ('INC','DEC'):
            f,p=(4,[]) if a=='A' else form(a)
            return [(0 if op=='INC' else 16)+f]+p
        if op=='MOV':
            if a=='C':return [0xa2,val(b)]
            if b=='C':return [0x92,val(a)]
            if a=='A':
                f,p=form(b)
                return [(0x70 if f==4 else 0xe0)+f]+p
            f,p=form(a)
            if b=='A':return [0xf0+f]+p
            g,q=form(b)
            if g==4:return [0x70+f]+p+q
            if f==5:return [0x80+g]+q+p
            if g==5:return [0xa0+f]+q
        alu=dict(ADD=32,ADDC=48,SUBB=144,ORL=64,ANL=80,XRL=96)
        if op in alu:
            if a=='A':
                f,p=form(b);return [alu[op]+f]+p
            if op in ('ANL','ORL','XRL'):
                return [alu[op]+2,val(a)] if b=='A' else [alu[op]+3,val(a),val(b)]
        raise ValueError(key)
    source=list(lines(name+'.a51'))
    for first in (True,False):
        pc=0;out={};active=[True]
        for place,s in source:
            try:
                if s.startswith('IF '):
                    expr=s[3:].split(' = ')
                    active.append(active[-1] and (expr==['1'] or val(expr[0])==val(expr[1])))
                    continue
                if s=='ELSE':active[-1]=active[-2] and not active[-1];continue
                if s=='ENDIF':active.pop();continue
                if not active[-1] or s.startswith(('$MOD51','NAME ','END')):continue
                if s.startswith('CSEG AT '):pc=val(s.split()[-1]);continue
                label=re.match(r'^(\w+):',s)
                equ=re.fullmatch(r'(\w+)\s+(DATA|BIT|EQU)\s+(\S+)',s)
                if label or equ:
                    k=(label or equ)[1];v=pc if label else val(equ[3])
                    if first and k in symbols:raise ValueError('duplicate '+k)
                    if not first and symbols[k]!=v:raise ValueError('phase error')
                    symbols[k]=v
                    if equ:continue
                    s=s[label.end():].strip()
                    if not s:continue
                op,*rest=s.split(None,1)
                args=[x.strip() for x in rest[0].split(',')] if rest else []
                for x in bytes(encode(op,args)):
                    if pc in out or pc>=0x10000:raise ValueError('address conflict')
                    out[pc]=x;pc+=1
            except Exception as e:raise ValueError(f'{place} {s}: {e}') from e
        if len(active)!=1:raise ValueError('IF nesting')
    if '--check' in sys.argv:
        ref={}
        for ln in (BUILD/(name+'.lst')).read_text('ascii',errors='replace').splitlines():
            m=re.match(r'^([0-9A-F]{4}) ([0-9A-F]{2,8})\s',ln)
            if m:
                for j,x in enumerate(bytes.fromhex(m[2])):ref[int(m[1],16)+j]=x
        for addr in sorted(out.keys()|ref.keys()):
            if out.get(addr)!=ref.get(addr):raise ValueError(f'{name} Keil difference {addr:04X}: {out.get(addr)} / {ref.get(addr)}')
        print(name,'Keil A51 comparison PASS')
    records=[]
    for addr in sorted(out):
        if addr-1 not in out or addr%16==0:records.append((addr,[]))
        records[-1][1].append(out[addr])
    text=[]
    for addr,row in records:
        data=bytes([len(row),addr>>8,addr&255,0]+row)
        text.append(':'+data.hex().upper()+f'{(-sum(data))&255:02X}')
    (HEX/(name+'.hex')).write_text('\n'.join(text+[':00000001FF','']),encoding='ascii')
    (BUILD/(name+'.json')).write_text(json.dumps(symbols,indent=2),encoding='ascii')
    print(name,len(out),'bytes, last address %04X'%max(out))
for name in ['V1_STAGE','V2_AUTO']:assemble(name)
