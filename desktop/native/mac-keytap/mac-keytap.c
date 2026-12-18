// 哒哒猫的听键盘小程序（只在 Mac 上用）。
//   只听，不拦：用的是"只能看"的监听（listen only），猫这边再忙也不会拖慢用户打字。
//   只要"输入监控"这一个权限。没有权限就不建监听，老实等着。
//   只说"哪个键（数字键码）按下了 / 松开了"。不碰字符，不写文件，不联网。
//
// 它是哒哒猫主进程的子进程。往标准输出一行说一件事：
//   P0 / P1      没有 / 有权限
//   T0 / T1      没在听 / 在听
//   d 12 / u 12  12 号键按下 / 松开（Mac 虚拟键码）
// 从标准输入收一个字母的命令：
//   c            再看一眼权限（重新把自己跑一遍再看，免得看到旧的答案）
//   r            请系统把"哒哒猫"列进"输入监控"名单（只在用户点了"去打开"以后才发）
// 标准输入一关（主进程没了）就退出。
#include <ApplicationServices/ApplicationServices.h>
#include <dispatch/dispatch.h>
#include <errno.h>
#include <fcntl.h>
#include <signal.h>
#include <spawn.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

#ifdef KEYTAP_TEST // 只给测试编：权限看一个文件在不在，键从标准输入的 "k 键码 按下 标志" 来；不碰系统的权限和监听
static bool perm(void) { const char *f = getenv("KEYTAP_PERM"); return f && access(f, F_OK) == 0; }
static void ask(void) { const char *f = getenv("KEYTAP_ASKED"); if (f) { int d = open(f, O_CREAT | O_WRONLY | O_APPEND, 0600); (void)!write(d, "r", 1); close(d); } }
#else
static bool perm(void) { return CGPreflightListenEventAccess(); } // 只看，不弹框
static void ask(void) { CGRequestListenEventAccess(); }
#endif

static char **g_argv;
static CFMachPortRef g_tap;
static CFRunLoopSourceRef g_src;
static dispatch_source_t g_timer;
static bool g_held[256];

static void out(const char *s, size_t n) { // 主进程没在读（管子满了）：丢掉，绝不等
  ssize_t r = write(1, s, n);
  (void)r;
}
static void say(const char *s) { out(s, strlen(s)); }
static void key(int kc, bool down) {
  if (kc < 0 || kc > 255) return;
  char b[16];
  if (down && g_held[kc]) { int n = snprintf(b, sizeof b, "u %d\n", kc); out(b, (size_t)n); } // 上一次的松开丢了（比如中间进了密码框）：补一个
  if (!down && !g_held[kc]) return;
  g_held[kc] = down;
  int n = snprintf(b, sizeof b, "%c %d\n", down ? 'd' : 'u', kc);
  out(b, (size_t)n);
}
static void release_all(void) { for (int i = 0; i < 256; i++) if (g_held[i]) key(i, false); }

// 修饰键只有一个"标志变了"的事件：按的是哪边，看标志里的左右位；没有左右位的键盘，看总的那一位再翻转
static void modifier(int kc, uint64_t f) {
  static const struct { int kc; uint64_t mine, both, any; } M[] = {
    { 56, 0x2, 0x6, kCGEventFlagMaskShift }, { 60, 0x4, 0x6, kCGEventFlagMaskShift },
    { 59, 0x1, 0x2001, kCGEventFlagMaskControl }, { 62, 0x2000, 0x2001, kCGEventFlagMaskControl },
    { 58, 0x20, 0x60, kCGEventFlagMaskAlternate }, { 61, 0x40, 0x60, kCGEventFlagMaskAlternate },
    { 55, 0x8, 0x18, kCGEventFlagMaskCommand }, { 54, 0x10, 0x18, kCGEventFlagMaskCommand },
  };
  if (kc == 57) { key(57, true); key(57, false); return; } // 大写锁定：系统每按一次只给一个事件，当成点一下
  for (size_t i = 0; i < sizeof M / sizeof *M; i++) if (M[i].kc == kc) {
    bool down = (f & M[i].both) ? (f & M[i].mine) != 0 : ((f & M[i].any) != 0 && !g_held[kc]);
    if (down != g_held[kc]) key(kc, down);
    return;
  }
}
static void handle(CGEventType t, int kc, uint64_t flags, bool repeat) {
  if (t == kCGEventKeyDown) { if (!repeat) key(kc, true); }
  else if (t == kCGEventKeyUp) key(kc, false);
  else if (t == kCGEventFlagsChanged) modifier(kc, flags);
}

static void begin(void);
static void end_tap(void) {
  if (!g_tap) return;
  CGEventTapEnable(g_tap, false);
  CFRunLoopRemoveSource(CFRunLoopGetMain(), g_src, kCFRunLoopCommonModes);
  CFMachPortInvalidate(g_tap);
  CFRelease(g_src); CFRelease(g_tap);
  g_src = NULL; g_tap = NULL;
  release_all();
  say("T0\n");
}
__attribute__((unused)) static CGEventRef on_event(CGEventTapProxy p, CGEventType t, CGEventRef e, void *u) {
  (void)p; (void)u;
  if (t == kCGEventTapDisabledByTimeout || t == kCGEventTapDisabledByUserInput) { // 系统把监听停了：权限还在就接着听
    dispatch_async(dispatch_get_main_queue(), ^{ if (!g_tap) return; if (perm()) CGEventTapEnable(g_tap, true); else { end_tap(); begin(); } });
    return e;
  }
  handle(t, (int)CGEventGetIntegerValueField(e, kCGKeyboardEventKeycode), CGEventGetFlags(e), CGEventGetIntegerValueField(e, kCGKeyboardEventAutorepeat) != 0);
  return e;
}
static bool start_tap(void) {
#ifdef KEYTAP_TEST
  return true;
#else
  CGEventMask m = CGEventMaskBit(kCGEventKeyDown) | CGEventMaskBit(kCGEventKeyUp) | CGEventMaskBit(kCGEventFlagsChanged);
  g_tap = CGEventTapCreate(kCGSessionEventTap, kCGHeadInsertEventTap, kCGEventTapOptionListenOnly, m, on_event, NULL);
  if (!g_tap) return false;
  g_src = CFMachPortCreateRunLoopSource(NULL, g_tap, 0);
  CFRunLoopAddSource(CFRunLoopGetMain(), g_src, kCFRunLoopCommonModes);
  CGEventTapEnable(g_tap, true);
  return true;
#endif
}
static void again(void) { // 把自己重新跑一遍（同一个进程号，管子都还在）：新的一遍才一定看到最新的权限
  execv(g_argv[0], g_argv);
  _exit(3);
}
static void every(double sec, dispatch_block_t fn) {
  if (g_timer) { dispatch_source_cancel(g_timer); dispatch_release(g_timer); }
  g_timer = dispatch_source_create(DISPATCH_SOURCE_TYPE_TIMER, 0, 0, dispatch_get_main_queue());
  dispatch_source_set_timer(g_timer, dispatch_time(DISPATCH_TIME_NOW, (int64_t)(sec * NSEC_PER_SEC)), (uint64_t)(sec * NSEC_PER_SEC), NSEC_PER_SEC / 2);
  dispatch_source_set_event_handler(g_timer, fn);
  dispatch_resume(g_timer);
}
static void begin(void) {
  if (!perm()) { say("P0\n"); every(10, ^{ if (perm()) begin(); }); return; } // 没权限：只每 10 秒看一眼
  say("P1\n");
  if (!start_tap()) { say("T0\n"); every(3, ^{ again(); }); return; } // 说有权限却建不起来：3 秒后整个再来
  say("T1\n");
  every(2, ^{ // 听着：每 2 秒看一眼权限还在不在、监听还开着没有
    if (!perm()) {
#ifdef KEYTAP_TEST
      release_all(); say("T0\n");
#endif
      end_tap(); begin();
    } else if (g_tap && !CGEventTapIsEnabled(g_tap)) CGEventTapEnable(g_tap, true);
  });
}
static void on_stdin(void) {
  char b[256];
  ssize_t n = read(0, b, sizeof b - 1);
  if (n == 0 || (n < 0 && errno != EAGAIN && errno != EINTR)) _exit(0); // 主进程没了
  if (n < 0) return;
#ifdef KEYTAP_TEST
  b[n] = 0;
  for (char *s = b, *l; (l = strsep(&s, "\n"));) { int ty, kc, rep; unsigned long long f; if (sscanf(l, "k %d %d %llx %d", &ty, &kc, &f, &rep) == 4) handle((CGEventType)ty, kc, f, rep); }
  if (b[0] == 'k') return;
#endif
  for (ssize_t i = 0; i < n; i++) {
    if (b[i] == 'r') { // 问系统的那一下另起一个短命的自己去做：系统的框要等用户点，不能被下面的"重新跑一遍"打断
      posix_spawn_file_actions_t fa; posix_spawn_file_actions_init(&fa);
      posix_spawn_file_actions_addopen(&fa, 0, "/dev/null", O_RDONLY, 0); posix_spawn_file_actions_addopen(&fa, 1, "/dev/null", O_WRONLY, 0);
      char *av[] = { g_argv[0], "ask", NULL }; extern char **environ; pid_t pid;
      posix_spawn(&pid, g_argv[0], &fa, NULL, av, environ);
      posix_spawn_file_actions_destroy(&fa);
    } else if (b[i] == 'c' && !g_tap) { if (perm()) begin(); else again(); }
  }
}
int main(int argc, char **argv) {
  g_argv = argv;
  if (argc > 1 && strcmp(argv[1], "ask") == 0) { alarm(120); ask(); return 0; }
  signal(SIGPIPE, SIG_IGN);
  signal(SIGCHLD, SIG_IGN); // 不留僵尸
  fcntl(0, F_SETFL, fcntl(0, F_GETFL) | O_NONBLOCK);
  fcntl(1, F_SETFL, fcntl(1, F_GETFL) | O_NONBLOCK);
  dispatch_source_t in = dispatch_source_create(DISPATCH_SOURCE_TYPE_READ, 0, 0, dispatch_get_main_queue());
  dispatch_source_set_event_handler(in, ^{ on_stdin(); });
  dispatch_resume(in);
  pid_t pp = getppid(); // 双保险：父进程没了也退
  if (pp <= 1) _exit(0);
  dispatch_source_t dead = dispatch_source_create(DISPATCH_SOURCE_TYPE_PROC, (uintptr_t)pp, DISPATCH_PROC_EXIT, dispatch_get_main_queue());
  dispatch_source_set_event_handler(dead, ^{ _exit(0); });
  dispatch_resume(dead);
  begin();
  CFRunLoopRun();
  return 0;
}
