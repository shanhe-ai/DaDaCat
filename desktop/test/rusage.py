# 读进程的累计：处理器秒、快核秒、指令数（十亿）、周期（十亿）、耗电（焦耳）。只读自己用户的进程，不用权限。用法：rusage.py pid pid ...
import ctypes, json, struct, sys
lib = ctypes.CDLL('/usr/lib/libproc.dylib')
tb = (ctypes.c_uint32 * 2)(); ctypes.CDLL('/usr/lib/libSystem.dylib').mach_timebase_info(tb); K = tb[0] / tb[1] / 1e9
out = {}
for p in sys.argv[1:]:
    buf = ctypes.create_string_buffer(1024)
    if lib.proc_pid_rusage(int(p), 6, buf): continue
    q = struct.unpack_from('<60Q', buf.raw, 16)
    # 0 user 1 sys ... v1 从 10；v2 16,17；v3 18..26；v4 27 logical 28 lifemax 29 instr 30 cycles 31.. 34 runnable；v5 35 flags；v6 36 uptime 37 sptime 38 pinstr 39 pcycles 40 energy_nj 41 penergy
    out[p] = dict(cpu=(q[0] + q[1]) * K, pcpu=(q[36] + q[37]) * K, ins=q[29] / 1e9, cyc=q[30] / 1e9, J=q[40] / 1e9, wk=q[2] + q[3], qos=[round(v * K, 2) for v in q[18:25]])
print(json.dumps(out))
