import os, subprocess, math
from PIL import Image, ImageDraw, ImageFont

W, H = 1080, 1920
FPS = 30
DUR = 26.0
TOTAL = int(DUR * FPS)

BASE = os.path.dirname(os.path.abspath(__file__))
ASSETS = os.path.join(BASE, "assets")
FONT = "/tmp/growthfonts/Poppins-ExtraBold.ttf"

# screenshots
def load_img(name, crop=None):
    p = os.path.join(ASSETS, name)
    im = Image.open(p).convert("RGB")
    if crop:
        im = im.crop(crop)
    return im

img_agents = load_img("preview4.png")   # metrics
img_discovery = load_img("preview3.png") # dashboard
img_analytics = load_img("preview2.png")  # analytics funnel
img_offer = load_img("offer_page.png", crop=(0, 0, 305, 1200))

font_big = ImageFont.truetype(FONT, 74)
font_med = ImageFont.truetype(FONT, 50)
font_small = ImageFont.truetype(FONT, 34)
font_brand = ImageFont.truetype(FONT, 42)

PURPLE = (108, 92, 231)
WHITE = (255, 255, 255)
GREY = (180, 180, 195)

scenes = [
    # (start, end, image, caption words, title)
    (0.0, 2.0, img_agents, "283 emails. 20 bounced. 0 sales.".split(), "HOOK"),
    (2.0, 7.0, img_discovery, "Mass sending does not earn. It burns your domain.".split(), "PROBLEM"),
    (7.0, 14.0, img_agents, "6 AI agents. Human approval before every email.".split(), "PIPELINE"),
    (14.0, 19.5, img_analytics, "283 sent. 20 bounced. 0 sales. Real numbers.".split(), "NUMBERS"),
    (19.5, 26.0, img_offer, "Founding 100. 149 dollars. One time. 365 days.".split(), "CTA"),
]

def gradient_bg(draw):
    for y in range(H):
        t = y / H
        r = int(10 + 18*t)
        g = int(8 + 10*t)
        b = int(30 + 40*t)
        draw.line([(0,y),(W,y)], fill=(r,g,b))

def draw_brand(draw):
    draw.text((60, 60), "ScaleFlow", font=font_brand, fill=WHITE)
    draw.text((60, 110), "AI Business Growth Agent", font=font_small, fill=GREY)

def fit_image(im, target_w):
    ratio = target_w / im.width
    return im.resize((target_w, int(im.height*ratio)), Image.LANCZOS)

def wrap_words(words, max_chars=20):
    lines = []
    cur = []
    for w in words:
        if len(" ".join(cur+[w])) > max_chars:
            lines.append(cur); cur=[w]
        else:
            cur.append(w)
    if cur: lines.append(cur)
    return lines

def render_frame(t):
    img = Image.new("RGB", (W,H), (0,0,0))
    draw = ImageDraw.Draw(img)
    gradient_bg(draw)
    draw_brand(draw)

    scene = scenes[-1]
    for s in scenes:
        if s[0] <= t < s[1]:
            scene = s; break
    start, end, base_img, words, title = scene
    dur = end - start
    progress = (t - start) / dur if dur>0 else 0
    progress = max(0, min(1, progress))

    zoom = 1.0 + 0.07 * progress
    target_w = int(920 * zoom)
    im = fit_image(base_img, target_w)
    if im.height > 1100:
        top = (im.height - 1100)//2
        im = im.crop((0, top, im.width, top+1100))
    x = (W - im.width)//2
    y = 260
    img.paste(im, (x,y))

    word_dur = dur / max(1, len(words))
    active_idx = int((t - start) / word_dur)
    active_idx = max(0, min(len(words)-1, active_idx))

    lines = wrap_words(words, max_chars=16)
    flat = []
    for line in lines:
        flat.extend(line)
    ai = min(active_idx, len(flat)-1)

    y0 = 1420
    line_h = 86
    idx = 0
    for line in lines:
        text = " ".join(line)
        bbox = draw.textbbox((0,0), text, font=font_big)
        lw = bbox[2]-bbox[0]
        cx = (W - lw)//2
        cy = y0 + (lines.index(line))*line_h
        x_cursor = cx
        for w in line:
            color = PURPLE if idx == ai else WHITE
            draw.text((x_cursor, cy), w, font=font_big, fill=color)
            wb = draw.textbbox((0,0), w+" ", font=font_big)
            x_cursor += wb[2]-wb[0]
            idx += 1

    if title == "NUMBERS":
        draw.text((W//2-230, 1320), "Founding 100: $149 one-time", font=font_med, fill=WHITE)
        draw.text((W//2-300, 1380), "365 days. First 100 companies. No auto-renew.", font=font_small, fill=GREY)
    if title == "CTA":
        draw.rectangle([(140, 1560),(940,1660)], fill=PURPLE)
        draw.text((230, 1575), "CLAIM FOUNDING 100 - $149", font=font_med, fill=WHITE)
        draw.text((W//2-260, 1690), "app.scaleflow2027.online/offer", font=font_small, fill=WHITE)
        draw.text((W//2-120, 1760), "ScaleFlow", font=font_big, fill=WHITE)

    draw.text((W//2-300, 1840), "Opt out any time. Human controls included.", font=font_small, fill=GREY)

    return img

def main():
    out_path = os.path.join(BASE, "out", "scaleflow_reel.mp4")
    os.makedirs(os.path.join(BASE, "out"), exist_ok=True)
    ffmpeg = "/opt/freebuff/ffmpeg/bin/ffmpeg"
    cmd = [ffmpeg, "-y", "-f", "rawvideo", "-pix_fmt", "rgb24",
           "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
           "-i", os.path.join(BASE, "music_new.mp3"),
           "-i", os.path.join(BASE, "whoosh.mp3"),
           "-i", os.path.join(BASE, "pop.mp3"),
           "-i", os.path.join(BASE, "click.mp3"),
           "-filter_complex",
           "[1:a]volume=0.35[music];"
           "[2:a]adelay=2000|2000, volume=0.6[w1];"
           "[2:a]adelay=7000|7000, volume=0.6[w2];"
           "[2:a]adelay=14000|14000, volume=0.6[w3];"
           "[2:a]adelay=19500|19500, volume=0.6[w4];"
           "[3:a]adelay=500|500, volume=0.5[p1];"
           "[4:a]adelay=5000|5000, volume=0.5[c1];"
           "[music][w1][w2][w3][w4][p1][c1]amix=inputs=7:duration=first:dropout_transition=0[aout]",
           "-map", "0:v", "-map", "[aout]",
           "-c:v", "libx264", "-preset", "medium", "-crf", "20",
           "-c:a", "aac", "-b:a", "128k",
           "-pix_fmt", "yuv420p", "-shortest", out_path]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    for i in range(TOTAL):
        t = i / FPS
        frame = render_frame(t)
        proc.stdin.write(frame.tobytes())
    proc.stdin.close()
    proc.wait()
    print("done", out_path)

if __name__ == "__main__":
    main()
