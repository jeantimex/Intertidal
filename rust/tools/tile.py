"""tile.py out.png cols width img..."""
import sys
from PIL import Image
o,c,w=sys.argv[1],int(sys.argv[2]),int(sys.argv[3]); f=sys.argv[4:]; h=w*9//16
im=Image.new('RGB',(w*c,h*-(-len(f)//c)))
for i,p in enumerate(f): im.paste(Image.open(p).convert('RGB').resize((w,h),Image.LANCZOS),(i%c*w,i//c*h))
im.save(o)
