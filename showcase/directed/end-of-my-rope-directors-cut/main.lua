-- end of my rope
-- director's cut

-- name|hint|rope|secs|things|par
-- a stake h hitch p post s scarecrow
-- c cabbage m pail b bell d dog
-- z sleeper k chained dog(r)
-- w water(w,h) x saw g gate
-- q pumpkin f rose j rotten stake
lvls=split([[the long way|the rope bends on posts.;wrong side = too short.;walk back to unwind.|87|60|a,32,76/c,116,60/c,20,60/c,96,116/c,116,96/c,60,24/p,80,100/p,76,72/p,56,68|9
big dinner|pumpkins make you fat, and;your rope gets shorter!;hold ❎ to start over.|75|60|a,24,68/q,60,68/q,84,40/q,88,100|6
straw man|circle a scarecrow once;with your rope;to pull it down.|80|70|a,28,68/s,76,46/s,76,94/c,112,68/c,48,24|10
guard dog|a tight rope trips dogs!;run rings, then turn back!;hold 🅾️ to pull it tight.|50|80|a,64,68/d,112,22,3/c,30,42/c,98,96/c,28,96|22
second helping|five steps ahead, please.;which one do you;want to eat last?|76|60|a,48,56/q,100,80/q,12,104/q,52,36/q,112,24/p,104,104/p,28,76|12
rose garden|a tight rope cuts roses.;cut one and you lose.;a slack rope is harmless.|83|60|a,20,96/c,104,100/c,40,52/c,24,24/c,100,64/f,104,36/f,84,28/f,76,100/f,56,92/p,56,68/p,12,68|9
rotten luck|bump a stake to be tied;to it. the grey ones;snap when you leave.|69|80|a,24,116/c,24,48/c,108,112/c,104,24/c,96,76/j,28,72/j,32,24/j,48,104|12
sleeping dogs|tight ropes ring bells, and;bells wake dogs. milk needs;a tight rope. careful!|93|70|a,20,68/p,52,48/p,52,88/b,72,68/b,88,40/b,88,96/z,100,56/z,100,84/m,72,40/m,72,96/c,112,68/c,108,28/c,108,108|9
two's a pack|a rope bent round posts;makes a fence.;tire out both dogs.|62|120|a,64,68/p,40,48/p,88,88/d,14,20,2/d,114,118,2/c,26,30/c,102,106/c,104,40/c,24,96|30
thorny path|three pumpkins.;one order works.;mind the roses.|90|60|a,28,44/q,84,116/q,104,24/q,56,96/f,32,112/f,12,100/f,76,60/p,84,96/p,116,40|11
pumpkin soup|sweep a tight rope over;the pails to spill them.;a short rope won't reach.|78|80|a,72,80/q,72,100/q,112,36/q,36,68/m,44,104/m,20,44/j,16,80|11
straw supper|which scarecrow is in your;way? which pumpkin will be;out of reach later?|81|80|a,56,96/q,76,48/q,100,116/q,108,32/s,100,68/s,28,92|14
one way home|two grey stakes, three;pumpkins. only one;of them can go first.|84|80|a,88,108/q,116,100/q,16,56/q,28,28/j,108,68/j,44,112|14
sheepdog trials|three dogs, two roses.;pull tight in the;right place.|58|120|a,64,68/p,40,68/p,88,68/d,14,20,2/d,114,20,2/d,64,118,2/f,64,34/f,64,102|17
harvest moon|five pumpkins.;the shortest rope;on the farm.|63|90|a,40,72/q,92,40/q,16,60/q,60,64/q,84,104/q,20,36/p,112,68/p,44,32|11
end of my rope|saw through the rope! hold;it tight on both blades,;then run for the gate.|66|120|a,30,68/x,58,34/x,58,102/p,54,68/z,92,30/z,92,68/z,92,106/d,14,20/w,74,44,8,48/g,122,68/f,30,40/f,30,96|18]],"\n")

function ang(p,x,y) return atan2(x-p.x,y-p.y) end
function norm(a) return (a+.5)%1-.5 end
function dist(ax,ay,bx,by)
 local dx,dy=(ax-bx)/16,(ay-by)/16
 return sqrt(dx*dx+dy*dy)*16
end
-- point to segment distance
function segd(x,y,a,b)
 local dx,dy=(b.x-a.x)/16,(b.y-a.y)/16
 local l=dx*dx+dy*dy
 local t=l<.001 and 0 or mid(0,((x-a.x)/16*dx+(y-a.y)/16*dy)/l,1)
 return dist(x,y,a.x+(b.x-a.x)*t,a.y+(b.y-a.y)*t)
end

------------------------------ rope
-- rope = stack of pivots. o:post
-- s:wind side a:wound angle
-- d:last heading l:length so far
coilr=16
function coil(p,a) return p.o==rope[1].o and #rope==1 and 0 or max(0,a*p.s)*coilr end
function turn(p,x,y)
 local n=ang(p,x,y)
 p.a+=norm(n-p.d)
 p.d=n
end
function tie(o)
 rope={{x=o.x,y=o.y,o=o,s=1,a=0,d=ang(o,g.x,g.y),l=0}}
 anchor=o
end
function used()
 local p=rope[#rope]
 return p.l+coil(p,p.a)+dist(p.x,p.y,g.x,g.y)
end
function sweep(ax,ay,bx,by)
 for n=1,8 do
  local p=rope[#rope]
  local a0=ang(p,ax,ay)
  local da=norm(ang(p,bx,by)-a0)
  local s,ba,bq=sgn(da),abs(da)
  local d0,d1=dist(p.x,p.y,ax,ay),dist(p.x,p.y,bx,by)
  for q in all(posts) do
   if q~=p.o then
    local qa=norm(ang(p,q.x,q.y)-a0)*s
    if qa>0 and qa<=ba and dist(p.x,p.y,q.x,q.y)<d0+(d1-d0)*qa/abs(da) then
     ba,bq=qa,q
    end
   end
  end
  if(not bq) break
  turn(p,bq.x,bq.y)
  local q={x=bq.x,y=bq.y,o=bq,s=s,a=0,d=p.d,l=p.l+coil(p,p.a)+dist(p.x,p.y,bq.x,bq.y)}
  add(rope,q)
  local r=dist(bq.x,bq.y,ax,ay)
  ax,ay=q.x+cos(q.d)*r,q.y+sin(q.d)*r
  sfx(8,3)
 end
 local p=rope[#rope]
 turn(p,bx,by)
 while #rope>1 and p.a*p.s<-.002 do
  deli(rope)
  p=rope[#rope]
  turn(p,bx,by)
 end
end
-- scarecrow gone: rope snaps
-- straight past it
function unpost(q)
 del(posts,q)
 local nr,old={rope[1]},rope
 rope=nr
 nr[1].d=ang(nr[1],old[2] and old[2].x or g.x,old[2] and old[2].y or g.y)
 for i=2,#old do
  if(old[i].o~=q) add(nr,old[i])
 end
 -- rebuild lengths and headings
 for i=2,#nr do
  local p,c=nr[i-1],nr[i]
  c.l=p.l+coil(p,p.a)+dist(p.x,p.y,c.x,c.y)
 end
 local p=nr[#nr]
 if p.o==old[#old].o then return end
 p.d=ang(p,q.x,q.y)
 sweep(q.x,q.y,g.x,g.y)
end
function ropehit(x,y,r)
 if(not tight) return
 for i=1,#rope do
  local b=rope[i+1] or g
  if(segd(x,y,rope[i],b)<r) return true
 end
end

------------------------------ setup
function _init()
 cartdata"wighawag_endrope_2"
 menuitem(1,"retry field",function() if(mode~="title") load_lv(lv) end)
 menuitem(2,"skip field",function() if(mode~="title" and lv<#lvls) load_lv(lv+1) end)
 best=max(1,dget(0))
 lv,mode,t,shake=1,"title",0,0
 caught,trips,secs=0,0,0
 lv=1
 load_lv(1)
 mode="title"
 sel=best
 music(0,0,7)
end

function load_lv(n)
 lv=n
 local f=split(lvls[n],"|",false)
 name,hint,len,time0,par=f[1],split(f[2],";"),tonum(f[3]),f[4]*30,f[6]*10
 len0,moved,quit,reel=len,false,0,false
 dusk=time0
 posts,items,dogs,water,parts,floats={},{},{},{},{},{}
 saws,gate,free={},nil,false
 cut,left,modet,shake,lock,tight,bite=0,0,0,0,nil,false,false
 g={x=64,y=64,f=false,w=0}
 for s in all(split(f[5],"/",false)) do
  local v=split(s)
  local k,o=v[1],{k=v[1],x=v[2],y=v[3],r=v[4],h=v[5],t=0}
  if k=="a" or k=="h" or k=="p" or k=="s" or k=="j" then
   add(posts,o)
   if(k=="a") g.x,g.y=o.x+9,o.y+2 tie(o) o.k="h"
   if(k=="s") left+=1
  elseif k=="c" or k=="m" or k=="q" then
   add(items,o) left+=1
  elseif k=="b" or k=="f" then add(items,o)
  elseif k=="w" then add(water,o)
  elseif k=="x" then o.n=0 add(saws,o) left+=1
  elseif k=="g" then gate=o left+=1
  else
   o.vx,o.vy,o.hx,o.hy,o.st,o.t=0,0,o.x,o.y,k=="z" and "sleep" or "wake",80
   if(k=="d" and o.r) o.hp=o.r left+=1
   if(k~="k") o.r=nil
   add(dogs,o)
  end
 end
 total=left
 -- meadow decoration
 srand(n*7)
 deco={}
 for i=1,46 do
  add(deco,{rnd(124),12+rnd(112),flr(rnd(4))})
 end
 mode="card"
end

function inwater(x,y,r)
 for w in all(water) do
  if(x>w.x-r and x<w.x+w.r+r and y>w.y-r and y<w.y+w.h+r) return true
 end
end
function burst(x,y,c,n,sp)
 for i=1,n do
  local a,s=rnd(),rnd(sp or 2)
  add(parts,{x=x,y=y,vx=cos(a)*s,vy=sin(a)*s-.5,t=10+rnd(14),c=c})
 end
end
function say(x,y,s,c) add(floats,{x=x,y=y,s=s,c=c or 7,t=32}) end

------------------------------ update
function _update()
 t+=1
 modet+=1
 shake=max(0,shake-1)
 for p in all(parts) do
  p.x+=p.vx p.y+=p.vy p.vy+=.08 p.t-=1
  if(p.t<0) del(parts,p)
 end
 for p in all(floats) do
  p.y-=.4 p.t-=1
  if(p.t<0) del(floats,p)
 end
 local go=btnp(4) or btnp(5)
 if mode=="title" then
  if(btnp(0)) sel=max(1,sel-1) sfx(8,3)
  if(btnp(1)) sel=min(best,sel+1) sfx(8,3)
  if(go) caught,trips,secs=0,0,0 load_lv(sel) sfx(9,3)
 elseif mode=="card" then
  if(go and modet>8) mode="play" waitrel=true modet=0 sfx(9,3)
 elseif mode=="play" then
  play()
 elseif mode=="lost" then
  if(go and modet>20) load_lv(lv)
 elseif mode=="won" then
  if modet>20 and go or modet>100 then
   if lv<#lvls then load_lv(lv+1) else mode="end" modet=0 end
  end
 elseif mode=="end" then
  if(go and modet>40) sel=1 load_lv(1) mode="title"
 end
end

function lose(why)
 mode,modet,lostwhy="lost",0,why
 caught+=1
 shake=10
 burst(g.x,g.y,7,14)
 sfx(5,3)
end
function win()
 mode,modet="won",0
 if(lv<#lvls and lv+1>best) best=lv+1 dset(0,best)
 took=ceil((time0-dusk)/3)
 record=dget(lv)==0 or took<dget(lv)
 if(record) dset(lv,took)
 gold=took<=par
 sfx(7,3)
 for i=1,5 do burst(g.x,g.y,7+i,6,3) end
end
function goal(x,y,s)
 left-=1
 say(x-8,y-8,s,10)
end

function movegoat()
 local dx,dy=0,0
 if(btn(0)) dx-=1
 if(btn(1)) dx+=1
 if(btn(2)) dy-=1
 if(btn(3)) dy+=1
 if(dx~=0) g.f=dx<0
 g.mv=dx~=0 or dy~=0
 if(dx~=0 and dy~=0) dx*=.707 dy*=.707
 local sp=1.5
 local ox,oy=g.x,g.y
 local x,y=mid(5,ox+dx*sp,122),mid(15,oy+dy*sp,122)
 if(inwater(x,oy,3)) x=ox
 if(inwater(x,y,3)) y=oy
 -- a rope a pumpkin just shortened
 -- reels the goat in, every other
 -- frame so he can still step free
 local u=free and 0 or used()
 if(u<=len+.5) reel=false
 local cap=max(lock or len,reel and dusk%2<1 and u-1.5 or u)
 if(free) cap=0
 for i=1,3 do
  for q in all(posts) do
   local d=dist(x,y,q.x,q.y)
   if d<6 then
    if(d<.1) d=1 x=q.x+1
    x,y=q.x+(x-q.x)/d*6,q.y+(y-q.y)/d*6
    if((q.k=="h" or q.k=="j") and q~=anchor and not free and g.mv) hitch=q
   end
  end
  if not free then
   local p=rope[#rope]
   lim=cap-p.l-coil(p,p.a+norm(ang(p,x,y)-p.d))
   local d=dist(x,y,p.x,p.y)
   over=d-lim
   if over>0 and d>1 then
    local m=max(lim,4)
    x,y=p.x+(x-p.x)/d*m,p.y+(y-p.y)/d*m
   end
  end
 end
 if not free then
  local p=rope[#rope]
  local function bad(x,y)
   local d=dist(x,y,p.x,p.y)
   return max(0,d-cap+p.l+coil(p,p.a+norm(ang(p,x,y)-p.d))-1)+max(0,5.5-d)
  end
  local b=bad(x,y)
  if(b>0 and b>=bad(ox,oy)) x,y=ox,oy
 end
 if(inwater(x,y,2.5)) x,y=ox,oy
 if(x<4 or x>123 or y<14 or y>123) x,y=ox,oy
 g.x,g.y=x,y
 if dist(x,y,ox,oy)>.3 then
  g.w+=1
  if(g.w%8==0) add(parts,{x=x,y=y+4,vx=0,vy=-.3,t=8,c=11})
 end
 if(not free) sweep(ox,oy,x,y)
end

function play()
 -- take your time: the sun waits
 -- for the first step
 if(btn()&15>0) moved=true
 if moved or #dogs>0 then dusk-=1 end
 -- hold x: start over
 quit=btn(5) and quit+1 or 0
 if(quit>=20) sfx(9,3) load_lv(lv) mode="play" waitrel=true return
 secs+=1/30
 if(dusk==300) sfx(10,3) say(40,20,"sundown soon!",9)
 if(dusk<=0) return lose("the farmer locks up at sundown.")
 -- bite: gather slack
 local b=btn(4)
 if(not b) waitrel=false
 bite=b and not waitrel and not free
 if bite then
  if(not lock) sfx(11,3) lock=max(10,min(len,used()+.1))
 else lock=nil end
 hitch=nil
 movegoat()
 if hitch then
  if anchor.k=="j" then
   del(posts,anchor) burst(anchor.x,anchor.y,4,16)
   sfx(4,3) say(anchor.x-10,anchor.y-8,"crack!",9)
  end
  tie(hitch)
  sfx(9,3) say(hitch.x-10,hitch.y-10,"tied!")
  burst(hitch.x,hitch.y,15,8)
  lock=nil
 end
 local u=free and 0 or used()
 tight=not free and (bite or u>len*.88)
 -- scarecrows
 if not free then
  for p in all(rope) do
   if p.o.k=="s" then
    p.o.t=abs(p.a)
    if p.a*p.s>=1 then
     burst(p.x,p.y,10,24) burst(p.x,p.y,9,12)
     shake=5 sfx(4,3)
     goal(p.x,p.y,"timber!")
     unpost(p.o)
     break
    end
   end
  end
 end
 for o in all(items) do
  o.t=max(0,o.t-1)
  local d=dist(o.x,o.y,g.x,g.y)
  if o.k=="q" then
   if d<8 then
    del(items,o) goal(o.x,o.y,"burp!") burst(o.x,o.y,9,16)
    sfx(0,3) shake=3 len-=10 reel=true
    if(lock) lock=min(lock,len)
   end
  elseif o.k=="f" then
   if(ropehit(o.x,o.y,3)) burst(o.x,o.y,8,20) return lose("you cut the farmer's roses.")
  elseif o.k=="c" then
   if(d<8) del(items,o) goal(o.x,o.y,"munch") burst(o.x,o.y,11,10) sfx(0,3)
  elseif o.k=="m" then
   if ropehit(o.x,o.y,3) then
    del(items,o) goal(o.x,o.y,"splosh") burst(o.x,o.y,7,20) sfx(1,3) shake=3
   end
  elseif o.t==0 and (d<7 or ropehit(o.x,o.y,3)) then
   o.t=45 sfx(3,3) say(o.x-8,o.y-10,"clang!",10)
   for z in all(dogs) do
    if(z.st=="sleep") z.st="wake" z.t=30
   end
  end
 end
 foreach(dogs,updog)
 if(mode~="play") return
 -- saws
 for s in all(saws) do
  if not free and s.n<60 and ropehit(s.x,s.y,7) then
   s.n+=1
   add(parts,{x=s.x,y=s.y,vx=rnd(3)-1.5,vy=-rnd(2),t=12,c=9+rnd(2)})
   if(s.n%12==1) sfx(12,3)
   if s.n>=60 then
    cut+=1 left-=1
    if cut<#saws then
     say(s.x-16,s.y-14,"half cut!",10) shake=4 sfx(4,3)
     dogs[1].st="wake" dogs[1].t=30
    else
     free=true tight=false lock=nil
     shake=8 sfx(6,3) say(s.x-10,s.y-14,"free!!",10)
     for p in all(rope) do burst(p.x,p.y,15,10) end
     for z in all(dogs) do
      if(z.st=="sleep") z.st="wake" z.t=36
     end
    end
   end
  end
 end
 if(gate and free and g.x>115 and abs(g.y-gate.y)<13) left=0
 if(left<=0) win()
end

function updog(d)
 d.t-=1
 local gd=dist(d.x,d.y,g.x,g.y)
 if(d.st=="tired") return
 if d.st=="sleep" then
  if(gd<8) d.st="wake" d.t=30 sfx(2,3)
  return
 end
 if d.st=="stun" then
  d.x+=d.vx d.y+=d.vy d.vx*=.85 d.vy*=.85
  if d.t<0 then
   if d.hp==0 then d.st="tired" else d.st="wake" d.t=24 end
  end
 elseif d.st=="wake" then
  if(d.t==20) sfx(2,3)
  if(d.t<0) d.st="run"
 else
  local tx,ty=g.x,g.y
  -- chained dogs only care nearby
  if d.r and dist(d.hx,d.hy,tx,ty)>d.r+10 then tx,ty=d.hx,d.hy end
  local td=max(1,dist(d.x,d.y,tx,ty))
  local sp=min(d.r and .95 or .95+lv*.015,td/6)
  d.vx+=((tx-d.x)/td*sp-d.vx)*.12
  d.vy+=((ty-d.y)/td*sp-d.vy)*.12
  for e in all(dogs) do
   if e~=d then
    local ed=dist(d.x,d.y,e.x,e.y)
    if(ed<12 and ed>.1) d.vx+=(d.x-e.x)/ed*.15 d.vy+=(d.y-e.y)/ed*.15
   end
  end
  if gd>6.5 and ropehit(d.x,d.y+1,3.5) then
   d.st="stun" d.t=100 trips+=1
   if(t-(lastt or -99)<20) say(g.x-14,g.y-16,"double!",10) sfx(7,3)
   lastt=t
   d.vx*=1.8 d.vy*=1.8
   shake=4 sfx(13,3) 
   if d.hp then d.hp-=1 end
   if d.hp==0 then goal(d.x-8,d.y,"worn out!") else say(d.x-10,d.y-8,"tripped!",7) end
   burst(d.x,d.y,6,10)
   return
  end
  if(gd<6.5) lose("caught by the dog.")
 end
 -- walls
 local x,y=d.x,d.y
 if d.st=="run" then x+=d.vx y+=d.vy end
 for q in all(posts) do
  local e=dist(x,y,q.x,q.y)
  if(e<5 and e>.1) x,y=q.x+(x-q.x)/e*5,q.y+(y-q.y)/e*5
 end
 if(inwater(x,d.y,3)) x=d.x
 if(inwater(x,y,3)) y=d.y
 if d.r then
  local e=dist(x,y,d.hx,d.hy)
  if(e>d.r) x,y=d.hx+(x-d.hx)/e*d.r,d.hy+(y-d.hy)/e*d.r
 end
 d.x,d.y=mid(5,x,122),mid(15,y,122)
end

------------------------------ draw
function cprint(s,y,c,o)
 local x=64-#s*2
 if o then
  for i=-1,1 do for j=-1,1 do print(s,x+i,y+j,o) end end
 end
 print(s,x,y,c)
end
function panel(y,h,c)
 rectfill(8,y,119,y+h,1)
 rect(8,y,119,y+h,c or 7)
end

function drawrope()
 local slack=max(0,len-used())
 for pass=0,1 do
  for i=1,#rope do
   local a,b=rope[i],rope[i+1] or {x=g.x+(g.f and -3 or 3),y=g.y}
   if tight then
    local c=pass==0 and 1 or (bite and 10 or 7)
    line(a.x,a.y+1-pass,b.x,b.y+1-pass,c)
    if(pass==1) line(a.x,a.y-1,b.x,b.y-1,c)
   else
    local amp=min(4,slack/8)
    local d=max(1,dist(a.x,a.y,b.x,b.y))
    local nx,ny=-(b.y-a.y)/d,(b.x-a.x)/d
    local n=max(2,d\5)
    local px,py=a.x,a.y
    for j=1,n do
     local f=j/n
     local w=sin(f*max(1,d\24))*amp*sin(f/2)
     local x,y=a.x+(b.x-a.x)*f+nx*w,a.y+(b.y-a.y)*f+ny*w
     line(px,py+1-pass,x,y+1-pass,pass==0 and 1 or 15)
     px,py=x,y
    end
   end
  end
 end
end

function drawdog(d)
 local x,y,f=d.x-8,d.y-7,d.vx<0
 if d.r then
  -- chain
  local n=8
  for i=0,n do
   local f=i/n
   circfill(d.hx+(d.x-d.hx)*f,d.hy+(d.y-d.hy)*f,.5,i%2==0 and 6 or 13)
  end
 end
 if d.st=="sleep" or d.st=="tired" then
  spr(36,x,y,2,2)
  print("z",d.x+6+sin(t/60)*2,d.y-10-(t/12)%5,7)
 elseif d.st=="stun" then
  spr(32,x,y-2,2,2,f,true)
  for i=0,2 do
   local a=t/30+i/3
   pset(d.x+cos(a)*8,d.y-7+sin(a)*3,10)
   pset(d.x+cos(a)*8+1,d.y-7+sin(a)*3,10)
  end
 else
  spr(d.st=="run" and t%8<4 and 34 or 32,x,y,2,2,f)
  if(d.st=="wake" and d.t<30) print("!",d.x-1,d.y-14+d.t%4/2,8)
 end
 for i=1,d.hp or 0 do
  rectfill(d.x-6+i*4,d.y+7,d.x-4+i*4,d.y+8,8)
 end
end

function drawposts(front)
 for q in all(posts) do if front==(q.y>g.y+1) then
  if q.k=="s" then
   spr(40,q.x-8,q.y-11,2,2)
  elseif q.k=="j" then
   spr(38,q.x-4,q.y-5)
  elseif q.k=="h" then
   spr(8,q.x-4,q.y-5)
  else spr(7,q.x-4,q.y-5) end
 end end
end

function world()
 cls(3)
 if(shake>0) camera(rnd(shake)-shake/2,rnd(shake)-shake/2)
 -- mown stripes
 fillp(0b0101101001011010.1)
 for i=0,3 do rectfill(i*32,9,i*32+15,127,3) end
 fillp()
 for d in all(deco) do spr(9+d[3],d[1],d[2]) end
 for w in all(water) do
  rectfill(w.x-1,w.y-1,w.x+w.r+1,w.y+w.h+1,4)
  rectfill(w.x,w.y,w.x+w.r,w.y+w.h,12)
  rectfill(w.x,w.y,w.x+w.r,w.y+1,1)
  for i=0,w.h/8-1 do
   local wx=w.x+2+(i*13+t/10)%(w.r-6)
   line(wx,w.y+5+i*8,wx+3,w.y+5+i*8,7)
  end
 end
 -- fence
 for x=0,127,8 do
  spr(13,x,8)
 end
 if gate then
  rectfill(118,gate.y-13,127,gate.y+13,free and 10 or 4)
  rect(118,gate.y-13,127,gate.y+13,1)
  if free then
   if(t%16<10) print("➡️",g.x>104 and 119 or 119,gate.y-2,1)
  else
   for i=0,2 do line(119,gate.y-8+i*8,126,gate.y-8+i*8,1) end
  end
 end
 for d in all(dogs) do
  if(d.r) circ(d.hx,d.hy,d.r+5,2) circfill(d.hx,d.hy,2,5)
 end
 for o in all(items) do
  if o.k=="c" then spr(4,o.x-4,o.y-4+sin(t/40+o.x/50)*.9)
  elseif o.k=="m" then spr(5,o.x-4,o.y-4)
  elseif o.k=="q" then spr(14,o.x-4,o.y-4+sin(t/40+o.x/50)*.9)
  elseif o.k=="f" then spr(15,o.x-4,o.y-4)
  else spr(6,o.x-4+(o.t>0 and sin(o.t/8)*2 or 0),o.y-4) end
 end
 for s in all(saws) do
  local x,y,a0=s.x,s.y,s.n<60 and t/20 or 0
  circfill(x,y+1,8,1)
  for i=0,7 do
   local a=i/8-a0
   line(x,y,x+cos(a)*8,y+sin(a)*8,s.n<60 and 7 or 5)
  end
  circfill(x,y,5,s.n<60 and 6 or 5) circfill(x,y,2,8)
  if(s.n>0 and s.n<60) rectfill(x-9,y-13,x+9,y-10,1) rectfill(x-8,y-12,x-8+16*s.n/60,y-11,10)
 end
 if(not free) drawrope()
 drawposts(false)
 -- coils
 if not free then
  for i=2,#rope do
   local p=rope[i]
   local n=p.a*p.s
   for j=0,n*2 do line(p.x-2,p.y-1+j,p.x+2,p.y-1+j,tight and 7 or 15) end
   if p.o.k=="s" then
    -- wind progress ring
    for k=0,mid(0,n,1)*24 do
     local a=p.o.wd or 0
     pset(p.x+cos(k/24)*10,p.y+sin(k/24)*10,10)
    end
   end
  end
 end
 foreach(dogs,drawdog)
 spr(g.mv and g.w%8<4 and mode=="play" and 2 or 0,g.x-8,g.y-7,2,2,g.f)
 drawposts(true)
 if(bite) print("grr",g.x-5,g.y-14,10)
 for p in all(parts) do pset(p.x,p.y,p.c) if(p.t>12) pset(p.x+1,p.y,p.c) end
 for f in all(floats) do
  local x=mid(1,f.x,126-#f.s*4)
  print(f.s,x+1,f.y+1,1) print(f.s,x,f.y,f.c)
 end
 camera()
end

function hud()
 rectfill(0,0,127,8,1)
 print("rope",2,2,tight and 7 or 15)
 rect(19,2,51,6,13)
 if free then print("free!",24,2,10) else
  -- the bar is the rope you started
  -- with. grey: eaten away.
  local w=30*len/len0
  if(w<30) rectfill(21+w,3,50,5,5)
  rectfill(20,3,20+w*min(1,used()/len),5,tight and 7 or 15)
  pset(20+w*.88,2,8) pset(20+w*.88,6,8)
 end
 -- sun
 line(58,7,102,7,13)
 local f=1-dusk/time0
 local sx=60+40*f
 circfill(sx,5-sin(f/2)*-2,2,dusk<300 and t%8<4 and 8 or 10)
 print(left.." left",104,2,7)
 if(quit>4) rectfill(40,60,88,68,1) print("start over",44,62,7) line(40,69,40+quit*2.4,69,8)
end

function _draw()
 pal()
 if mode=="title" then
  world()
  rectfill(0,8,127,58,1)
  line(0,59,127,59,7)
  print("\^w\^tend of",10,15,7)
  print("\^w\^tmy rope",10,31,10)
  spr(0,90,30+sin(t/30),2,2,true)
  local r=0
  for x=71,90 do pset(x,38+sin(x/20)*2*sin(t/50),15) end
  print("director's cut",10,48,6)
  panel(76,46)
  cprint("⬅️ field "..sel.." of "..#lvls.." ➡️",82,7)
  local b=dget(sel)
  cprint(b>0 and "best "..b/10 .."s  gold "..split(lvls[sel],"|")[6].."s" or "arrows to walk",94,b>0 and (b<=split(lvls[sel],"|")[6]*10 and 10 or 11) or 6)
  cprint("🅾️ bite  ❎ start over",102,6)
  if(t%30<22) cprint("press 🅾️ to start",112,10)
  return
 end
 world()
 if mode=="end" then
  panel(24,84,10)
  cprint("free as a goat!",32,10)
  cprint("nobody ties you down.",42,7)
  cprint("fields cleared in "..flr(secs).."s",58,6)
  cprint("times caught: "..caught,67,6)
  local n=0
  for i=1,#lvls do if(dget(i)>0 and dget(i)<=split(lvls[i],"|")[6]*10) n+=1 end
  cprint("dogs tripped: "..trips.."  gold: "..n.."/"..#lvls,76,6)
  spr(t%8<4 and 0 or 2,(t*1.2)%92+8,86+abs(sin(t/24))*-4,2,2)
  if(modet>40) cprint("press 🅾️",100,13)
  return
 end
 if(dusk<300 and mode=="play") pal(3,131,1) pal(11,3,1)
 hud()
 local y=g.y>66 and 18 or 88
 if mode=="card" then
  -- keep the field visible: card sits
  -- on top, field can be studied
  panel(80,45)
  cprint("field "..lv..": "..name,84,10)
  for i=1,#hint do cprint(hint[i],86+i*7,7) end
  if(t%30<22) cprint("🅾️ go",117,13)
 elseif mode=="lost" and modet>12 then
  panel(y,28,8)
  cprint("got your goat!",y+5,8)
  cprint(lostwhy,y+13,7)
  cprint("🅾️ try again",y+21,13)
 elseif mode=="won" and modet>10 then
  panel(y,32,gold and 10 or 11)
  cprint(gold and "★ gold! ★" or "field cleared!",y+5,gold and 10 or 11)
  cprint("time "..took/10 .."s  gold "..par/10 .."s",y+14,7)
  cprint(record and "new best!" or "best "..dget(lv)/10 .."s",y+22,record and 10 or 6)
 end
end
