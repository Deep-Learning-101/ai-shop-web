#!/usr/bin/env python3
"""餐飲/酒吧網站 template 產生器：讀 site-config.json，把 templates/ 裡的
{{shop.name}} 等佔位符換成店家資料，產出到 output/。"""
import json, pathlib, re, shutil, sys

root = pathlib.Path(__file__).parent
cfg_path = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else root / "site-config.json"
cfg = json.loads(cfg_path.read_text(encoding="utf-8"))

def lookup(key):
    cur = cfg
    for part in key.split("."):
        cur = cur[part]
    return str(cur)

menu_path = root / "menu-data.json"
menu_data = json.loads(menu_path.read_text(encoding="utf-8")) if menu_path.exists() else {}

def render_menu(page, idx):
    sec = menu_data[page][int(idx)]
    parts = ['<section class="section menu">', f"    <h2>{sec['title']}</h2>"]
    for intro in sec.get("intro", []):
        if intro and intro != "回首頁":
            parts.append(f'    <p class="ambiance-text">{intro}</p>')
    parts.append('    <div class="menu-highlights">')
    for item in sec["items"]:
        parts.append('        <div class="menu-card">')
        if item["name"]:
            parts.append(f"            <h3>{item['name']}</h3>")
        for line in item["lines"]:
            parts.append(f"            {line}<br>")
        if item["image"]:
            parts.append(f'            <img loading="lazy" src="{item["image"]}" alt="{item["alt"]}">')
        parts.append("        </div>")
    parts.append("    </div>")
    parts.append("</section>")
    return "\n".join(parts)

out = root / "output"
out.mkdir(exist_ok=True)
missing = []
for tpl in sorted((root / "templates").glob("*.html")):
    text = tpl.read_text(encoding="utf-8")
    def repl(m):
        try:
            return lookup(m.group(1))
        except KeyError:
            missing.append((tpl.name, m.group(1)))
            return m.group(0)
    text = re.sub(r"\{\{menu:(\w+):(\d+)\}\}",
                  lambda m: render_menu(m.group(1), m.group(2)), text)
    rendered = re.sub(r"\{\{([\w.]+)\}\}", repl, text)
    (out / tpl.name).write_text(rendered, encoding="utf-8")
    print(f"產出 output/{tpl.name}")

for asset in ["style.css", "script.js"]:
    src = root / asset
    if src.exists():
        shutil.copy(src, out / asset)
        print(f"複製 output/{asset}")

if missing:
    print("警告：設定檔缺少以下欄位，佔位符未替換：")
    for f, k in sorted(set(missing)):
        print(f"  {f}: {{{{{k}}}}}")
    sys.exit(1)
theme = cfg.get("theme", {})
if theme:
    css_path = out / "style.css"
    css = css_path.read_text(encoding="utf-8")
    for var, key in [("--color-dark-bg", "darkBg"), ("--color-text-light", "textLight"),
                     ("--color-accent-gold", "accent"), ("--color-accent-hover", "accentHover")]:
        if key in theme:
            css = re.sub(rf"({re.escape(var)}:\s*)#[0-9a-fA-F]{{3,8}}",
                         rf"\g<1>{theme[key]}", css)
    css_path.write_text(css, encoding="utf-8")
    print("套用品牌色 output/style.css")

domain = cfg.get("shop", {}).get("domain", "")
pages = sorted(p.name for p in (root / "templates").glob("*.html"))
if domain:
    urls = "\n".join(
        f"  <url><loc>https://{domain}/"
        + ("" if p == "index.html" else p) + "</loc></url>"
        for p in pages)
    (out / "sitemap.xml").write_text(
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        + urls + "\n</urlset>\n", encoding="utf-8")
    (out / "robots.txt").write_text(
        f"User-agent: *\nAllow: /\nSitemap: https://{domain}/sitemap.xml\n",
        encoding="utf-8")
    shop = cfg.get("shop", {})
    (out / "llms.txt").write_text(
        f"# {shop.get('name','')}\n\n"
        f"地址：{shop.get('address','')}\n電話：{shop.get('phoneDisplay','')}\n"
        f"網站：https://{domain}/\n訂位：https://{domain}/booking.html\n"
        f"菜單：https://{domain}/foods.html、https://{domain}/drinks.html\n",
        encoding="utf-8")
    print("產出 output/sitemap.xml、robots.txt、llms.txt")

print("完成。把 output/ 內容推到 GitHub Pages repo 即可上線。")
