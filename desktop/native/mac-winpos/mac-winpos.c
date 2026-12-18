// 哒哒猫的"量窗口"小工具（只在 Mac 上用）：看系统设置的窗口在哪，好让"拖进名单"的小板贴着它走。
// 只读窗口的位置和大小，不读标题、不看画面、不碰键盘，不要任何权限。只在小板开着时跑，小板一关就退。
//
// 每 0.22 秒看一次，有变化才往标准输出写一行：
//   w 左 上 宽 高 几   系统设置的主窗口在哪（屏幕坐标，主屏左上角是 0,0）；"几"是它上面还压着几个自己的小窗（比如选文件的窗）
//   h                  系统设置开着，但窗口这会儿看不见（最小化了、在别的桌面）
//   n                  系统设置没开
// 标准输入一关（主进程没了、小板关了）就退出。
#include <ApplicationServices/ApplicationServices.h>
#include <libproc.h>
#include <poll.h>
#include <stdbool.h>
#include <stdio.h>
#include <string.h>
#include <unistd.h>

static pid_t g_pid; // 系统设置的进程号（找到过就记着）

static bool is_settings(pid_t pid) { // 只认系统自己的那个程序，不看名字（名字会翻译）
  char p[PROC_PIDPATHINFO_MAXSIZE] = "";
  if (proc_pidpath(pid, p, sizeof p) <= 0) return false;
  return strstr(p, "/System/Applications/System Settings.app/") == p || strstr(p, "/System/Applications/System Preferences.app/") == p; // 后一个是 macOS 12 的名字
}
static bool num(CFDictionaryRef d, CFStringRef k, int *v) {
  CFNumberRef n = CFDictionaryGetValue(d, k);
  return n && CFNumberGetValue(n, kCFNumberIntType, v);
}
static void look(char *out, size_t size) {
  CGRect best = CGRectZero, all[32];
  int count = 0, over = 0;
  CFArrayRef list = CGWindowListCopyWindowInfo(kCGWindowListOptionOnScreenOnly | kCGWindowListExcludeDesktopElements, kCGNullWindowID);
  for (CFIndex i = 0, n = list ? CFArrayGetCount(list) : 0; i < n && count < 32; i++) {
    CFDictionaryRef d = CFArrayGetValueAtIndex(list, i), b = CFDictionaryGetValue(d, kCGWindowBounds);
    int pid, layer;
    CGRect r;
    if (!b || !num(d, kCGWindowOwnerPID, &pid) || !num(d, kCGWindowLayer, &layer) || layer != 0) continue;
    if (pid != g_pid && !is_settings(pid)) continue;
    if (!CGRectMakeWithDictionaryRepresentation(b, &r) || r.size.width < 150 || r.size.height < 100) continue;
    g_pid = pid;
    all[count++] = r;
    if (r.size.width * r.size.height > best.size.width * best.size.height) best = r;
  }
  if (list) CFRelease(list);
  if (count) {
    for (int i = 0; i < count; i++) if (!CGRectEqualToRect(all[i], best) && CGRectIntersectsRect(all[i], best)) over++;
    snprintf(out, size, "w %.0f %.0f %.0f %.0f %d\n", best.origin.x, best.origin.y, best.size.width, best.size.height, over);
    return;
  }
  if (g_pid && !is_settings(g_pid)) g_pid = 0; // 它退了
  static int wait;
  if (!g_pid && --wait < 0) { // 窗口没看见：系统设置到底开没开（要把所有程序翻一遍，所以五次才翻一次，约 1 秒）
    wait = 4;
    pid_t pids[4096];
    int n = proc_listallpids(pids, sizeof pids);
    for (int i = 0; i < n && !g_pid; i++) if (is_settings(pids[i])) g_pid = pids[i];
  }
  snprintf(out, size, g_pid ? "h\n" : "n\n");
}
int main(void) {
  char was[64] = "", now[64], b[16];
  pid_t pp = getppid();
  for (;;) {
    look(now, sizeof now);
    if (strcmp(now, was)) { strcpy(was, now); if (write(1, now, strlen(now)) < 0) return 0; }
    struct pollfd f = { 0, POLLIN, 0 }; // 等 0.22 秒；管子一关马上醒
    if (poll(&f, 1, 220) > 0 && read(0, b, sizeof b) <= 0) return 0;
    if (getppid() != pp) return 0; // 双保险：主进程没了
  }
}
