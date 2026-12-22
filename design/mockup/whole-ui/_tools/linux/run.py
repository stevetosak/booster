import ctypes, os, subprocess, sys, time, json
import gi
gi.require_version("Gtk", "3.0")
gi.require_version("WebKit2", "4.1")
from gi.repository import Gtk, WebKit2, GLib, Gdk

url, out, settle, count, js = sys.argv[1], sys.argv[2], float(sys.argv[3]), float(sys.argv[4]), (sys.argv[5] if len(sys.argv) > 5 else "")
W, H = 1440, 900
win = Gtk.Window(title="glass")
win.set_decorated(False)
win.set_default_size(W, H)
visual = win.get_screen().get_rgba_visual()
if visual:
    win.set_visual(visual)
win.set_app_paintable(True)
view = WebKit2.WebView()
rgba = Gdk.RGBA(); rgba.parse("rgba(0,0,0,0)")
view.set_background_color(rgba)
st = view.get_settings()
st.set_property("enable-write-console-messages-to-stdout", True)
st.set_property("allow-file-access-from-file-urls", True)
win.add(view)
win.show_all()
win.move(0, 0)
view.load_uri(url)

x11 = ctypes.CDLL("libX11.so.6"); xd = ctypes.CDLL("libXdamage.so.1")
x11.XOpenDisplay.restype = ctypes.c_void_p
x11.XPending.argtypes = [ctypes.c_void_p]; x11.XNextEvent.argtypes = [ctypes.c_void_p, ctypes.c_void_p]; x11.XSync.argtypes = [ctypes.c_void_p, ctypes.c_int]
xd.XDamageQueryExtension.argtypes = [ctypes.c_void_p, ctypes.POINTER(ctypes.c_int), ctypes.POINTER(ctypes.c_int)]
xd.XDamageCreate.argtypes = [ctypes.c_void_p, ctypes.c_ulong, ctypes.c_int]; xd.XDamageCreate.restype = ctypes.c_ulong
xd.XDamageSubtract.argtypes = [ctypes.c_void_p, ctypes.c_ulong, ctypes.c_ulong, ctypes.c_ulong]

def cpu():
    total = {}
    for pid in filter(str.isdigit, os.listdir("/proc")):
        try:
            f = open(f"/proc/{pid}/stat").read()
        except OSError:
            continue
        name = f[f.index("(") + 1:f.rindex(")")]
        parts = f[f.rindex(")") + 2:].split()
        total[name] = total.get(name, 0) + (int(parts[11]) + int(parts[12])) / os.sysconf("SC_CLK_TCK")
    return total

def measure():
    from gi.repository import GdkX11
    xid = win.get_window().get_xid()
    d = x11.XOpenDisplay(None)
    ev, er = ctypes.c_int(), ctypes.c_int()
    xd.XDamageQueryExtension(d, ctypes.byref(ev), ctypes.byref(er))
    dmg = xd.XDamageCreate(d, xid, 3)
    x11.XSync(d, 0)
    buf = ctypes.create_string_buffer(256)
    draws, times = 0, []
    before, t0 = cpu(), time.time()
    end = t0 + count
    def poll():
        nonlocal draws
        hit = False
        while x11.XPending(d):
            x11.XNextEvent(d, buf)
            hit = True
        if hit:
            draws += 1
            xd.XDamageSubtract(d, dmg, 0, 0)
            x11.XSync(d, 0)
        if time.time() < end:
            return True
        after, span = cpu(), time.time() - t0
        used = {k: round(100 * (after[k] - before.get(k, 0)) / span, 1) for k in after if after[k] - before.get(k, 0) > 0.02}
        print(json.dumps({"page": os.path.basename(out), "draws_per_s": round(draws / span, 1), "cpu_percent": used}), flush=True)
        if out != "-":
            subprocess.run(["import", "-window", "root", out])
        Gtk.main_quit()
        return False
    GLib.timeout_add(3, poll)
    return False

def ready():
    if js:
        view.run_javascript(js, None, None, None)
    GLib.timeout_add(int(settle * 1000), measure)
    return False

view.connect("load-changed", lambda v, e: e == WebKit2.LoadEvent.FINISHED and GLib.timeout_add(1200, ready))
GLib.timeout_add_seconds(50, lambda: (print("time over", flush=True), Gtk.main_quit()))
Gtk.main()
