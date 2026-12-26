# sheet.py out.png height file... : lines screenshots up side by side
import sys; from PIL import Image
out, h, *fs = sys.argv[1:]; h = int(h); ims = [Image.open(f).convert("RGB") for f in fs]; ims = [i.resize((round(i.width * h / i.height), h), Image.LANCZOS) for i in ims]
w = Image.new("RGB", (sum(i.width + 12 for i in ims) - 12, h), "white"); x = 0
for i in ims: w.paste(i, (x, 0)); x += i.width + 12
w.save(out)
