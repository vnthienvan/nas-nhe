# Thu nas-helper tren cay thu muc gia. Khong can root.
import subprocess, sys, os, json, tempfile, shutil, zipfile, io
H=os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),"may-chu","nas-helper"); T=tempfile.mkdtemp(); S=T+"/ssd"; env={**os.environ,"NAS_HELPER_TEST":T}
os.makedirs(S+"/immich_data/library"); os.makedirs(S+"/immich_data/upload"); open(S+"/immich_data/library/a.jpg","w").write("anh goc")
os.makedirs(S+"/Chia-se/Con"); open(S+"/Chia-se/Ảnh Đà Nẵng.txt","w").write("xin chào"); open(S+"/Chia-se/Con/b.txt","w").write("b"*100)
ok=bad=0
def run(*a,inp=None):
    r=subprocess.run([sys.executable,"-IS",H,*a],input=inp,capture_output=True,env=env); return r.returncode,r.stdout,r.stderr.decode()
def J(*a,inp=None):
    c,o,e=run(*a,inp=inp); assert c==0,(a,e); return json.loads(o.decode().strip().splitlines()[-1])
def t(n,c):
    global ok,bad
    if c: ok+=1
    else: bad+=1; print("HONG:",n)
def deny(n,*a,inp=None):
    c,o,e=run(*a,inp=inp); t("chan "+n+" -> "+e.strip()[:60],c!=0 and "Traceback" not in e)
def snap(): return sorted((d,tuple(sorted(f)),tuple(open(d+"/"+x).read() for x in sorted(f))) for d,_,f in os.walk(S+"/immich_data"))
A=snap(); I="immich_data"
L=J("ls",""); t("ls goc",{x["n"] for x in L["items"]}=={"immich_data","Chia-se"} and any(x.get("lock") for x in L["items"])); t("ls khoa",J("ls",I)["locked"])
for v in (I,"/immich_data","IMMICH_DATA","./immich_data","immich_data/library","Immich_Data/library/a.jpg"):
    for c in (["mkdir",v,"x"],["rename",v,"x"],["trash",v],["move","Chia-se",v],["move",v,"Chia-se/Con"],["copy",v,"Chia-se/Con"],["put",v,"x.txt","1"],["smb-set","Thu",v,"0"],["link-add","t",v,"1"],["link-add","n",v,"1"]): deny(c[0]+" "+v,*c,inp=b"x")
for v in ("../x","Chia-se/../../x","immich_data.","immich_data ","Chia-se/../immich_data",".nas-thung-rac",".NAS-tam/x","a\nb"):
    for c in (["ls",v],["trash",v],["zip",v],["mkdir",v,"x"],["text",v]): deny(c[0]+" "+repr(v),*c)
for c in (["trash",""],["rename","","x"],["move","Chia-se",""],["smb-set","Goc","","0"],["link-add","t","","1"],["mkdir","Chia-se","a/b"],["mkdir","Chia-se",".."],["mkdir","Chia-se","a."],["mkdir","Chia-se","Con"],["rename","Chia-se/Con","Ảnh Đà Nẵng.txt"],["move","Chia-se/Con","Chia-se"],["ls","khong-co"],["purge","../../x"],["purge","0"*16],["restore","0"*16],["xoa"],[],["ls","a","b","c"],["smb-set","a]\n[b","Chia-se","0"],["smb-set","immich_data","Chia-se","0"],["smb-set","global","Chia-se","0"]): deny(str(c),*c)
os.symlink("/etc",S+"/duong-tat"); deny("symlink ls","ls","duong-tat"); deny("symlink text","text","duong-tat/hosts"); os.unlink(S+"/duong-tat")
t("immich nguyen ven sau khi thu pha",snap()==A)
t("mkdir",J("mkdir","Chia-se","Mới")["ok"]=="Chia-se/Mới"); t("rename",J("rename","Chia-se/Mới","Cũ")["ok"]=="Chia-se/Cũ"); t("doi hoa thuong",J("rename","Chia-se/Cũ","cũ")["ok"]=="Chia-se/cũ")
D=os.urandom(3_000_000); c,o,e=run("put","Chia-se","to.bin",str(len(D)),inp=D); t("put",c==0 and open(S+"/Chia-se/to.bin","rb").read()==D and str(len(D)).encode() in o.split())
t("put trung ten",J("put","Chia-se","to.bin","3",inp=b"abc")["ok"]=="Chia-se/to (2).bin"); t("put rong",J("put","Chia-se","rong","0",inp=b"")["ok"]); deny("put thieu","put","Chia-se","thieu.bin","10",inp=b"abc"); t("khong de lai file tam",os.listdir(S+"/.nas-tam")==[] and not os.path.exists(S+"/Chia-se/thieu.bin"))
t("copy tu immich",J("copy","Chia-se",I+"/library/a.jpg",I+"/library")["ok"]==2 and open(S+"/Chia-se/library/a.jpg").read()=="anh goc"); t("move",J("move","Chia-se/Con","Chia-se/to.bin")["ok"]==1 and os.path.exists(S+"/Chia-se/Con/to.bin"))
t("tim bo dau",[x["n"] for x in J("search","","da nang")["items"]]==["Ảnh Đà Nẵng.txt"]); t("text",J("text","Chia-se/Ảnh Đà Nẵng.txt")["text"]=="xin chào"); t("info",J("info","Chia-se/Con")["count"]==2)
c,o,e=run("zip","Chia-se/Con","Chia-se/Ảnh Đà Nẵng.txt"); z=zipfile.ZipFile(io.BytesIO(o)); t("zip",z.testzip() is None and set(z.namelist())=={"Con/b.txt","Con/to.bin","Ảnh Đà Nẵng.txt"} and z.read("Con/to.bin")==D)
J("trash","Chia-se/Con","Chia-se/rong"); B=J("bin")["items"]; t("thung rac",{x["n"] for x in B}=={"Con","rong"} and not os.path.exists(S+"/Chia-se/Con")); i={x["n"]:x["id"] for x in B}
J("restore",i["Con"]); t("khoi phuc",os.path.exists(S+"/Chia-se/Con/b.txt")); J("purge",i["rong"]); t("xoa han",J("bin")["items"]==[] and os.listdir(S+"/.nas-thung-rac")==[])
os.makedirs(T+"/etc",exist_ok=True)
t("tk",J("acct-add","khach",inp=b"mat-khau-dai-1\n")["ok"]=="khach"); [deny("tk "+a,"acct-add",a,inp=p) for a,p in (("khach",b"mat-khau-dai-1\n"),("ro",b"mat-khau-dai-1\n"),("-x-y",b"mat-khau-dai-1\n"),("ngan",b"ngan\n"),("a:b",b"mat-khau-dai-1\n"))]; deny("xoa tk la","acct-del","root"); deny("doi mk la","acct-pass","immich_smb",inp=b"mat-khau-dai-1\n")
J("smb-set","Chia sẻ","Chia-se","0"); X=open(T+"/etc/nas-them.conf").read(); t("smb conf","[Chia sẻ]" in X and "valid users = +nas-chiase" in X and "guest ok = no" in X); deny("xoa thu muc dang chia se","trash","Chia-se"); deny("doi ten dang chia se","rename","Chia-se","y"); J("smb-del","Chia sẻ"); t("smb bo","[" not in open(T+"/etc/nas-them.conf").read())
k=J("link-add","t","Chia-se/Con/b.txt","24")["ok"]; n=J("link-add","n","Chia-se/Con","1")["ok"]; t("link",open(f"{T}/www/t/{k}/b.txt").read()=="b"*100 and os.path.islink(f"{T}/www/n/{n}")); t("mo cong","8443" in open(T+"/etc/fw.nft").read()); deny("han","link-add","t","Chia-se","9999")
q=json.load(open(T+"/etc/chia-se.json")); q["links"][k]["exp"]=1; json.dump(q,open(T+"/etc/chia-se.json","w")); run("link-clean"); t("het han",not os.path.exists(f"{T}/www/t/{k}") and os.path.exists(S+"/Chia-se/Con/b.txt")); J("link-del",n); t("dong cong","8443" not in open(T+"/etc/fw.nft").read() and os.path.isdir(S+"/Chia-se/Con"))
t("state",J("state")["accounts"]==["khach"]); J("acct-del","khach"); t("xoa tk",J("state")["accounts"]==[]); t("immich nguyen ven",snap()==A)
fw=lambda: open(T+"/etc/fw.nft").read()
J("proto","ftps","1"); c=open(T+"/etc/ftp.conf").read(); t("ftps bat buoc ma hoa","TLSRequired on" in c and "SFTPEngine" not in c); t("cong ftps"," 21," in fw() and "50019" in fw() and "2222" not in fw() and "8443" not in fw()); deny("doi ten thu muc dang mo ftp","rename","Chia-se","y")
J("proto","ftp","1"); t("ftp+ftps","TLSRequired off" in open(T+"/etc/ftp.conf").read()); J("proto","ftps","0"); t("chi ftp","TLSEngine" not in open(T+"/etc/ftp.conf").read()); J("proto","ftp","0"); J("proto","sftp","1"); c=open(T+"/etc/ftp.conf").read(); t("chi sftp","SFTPEngine on" in c and "PassivePorts" not in c and "2222" in fw() and " 21" not in fw()); J("proto","sftp","0"); t("tat het dong cong","{" not in fw()); deny("giao thuc la","proto","telnet","1"); t("state ftp",J("state")["ftp"]=={"ftps":False,"sftp":False,"ftp":False})
J("nfs","1","10.0.0.20","10.0.0.20"); t("nfs xuat dung may",open(T+"/etc/nas.exports").read().count("10.0.0.20(")==1 and "all_squash" in open(T+"/etc/nas.exports").read() and "*" not in open(T+"/etc/nas.exports").read() and "2049" in fw())
for x in ("*","10.0.0.0/24","192.168.1.5","10.0.0.999","10.0.0.5(rw)","10.0.0.05"): deny("nfs ip la "+x,"nfs","1",x)
deny("nfs khong co may","nfs","1"); J("nfs","0","10.0.0.20"); t("tat nfs","{" not in fw() and open(T+"/etc/nas.exports").read()=="")
import time
U=T+"/usb/THE-NHO"; os.makedirs(U+"/DCIM/100"); os.makedirs(U+"/rong"); open(U+"/DCIM/100/a.jpg","wb").write(b"1"*3000000); open(U+"/DCIM/100/b.jpg","wb").write(b"2"*10); os.symlink("/etc/passwd",U+"/DCIM/lay-trom"); os.symlink("/etc",U+"/DCIM/etc"); os.mkfifo(U+"/DCIM/ong")
def wait():
    for _ in range(100):
        j=J("job")
        if j.get("state")!="running": return j
        time.sleep(.05)
t("usb liet ke",[x["id"] for x in J("usb")["usb"]]==["THE-NHO"]); t("usb ls bo symlink",[x["n"] for x in J("usb-ls","THE-NHO","DCIM")["items"]]==["100"]); deny("usb thoat","usb-ls","THE-NHO","../../ssd"); deny("usb qua symlink","usb-ls","THE-NHO","DCIM/etc"); deny("usb la","usb-ls","KHAC","")
os.makedirs(S+"/Nhap",exist_ok=True)
J("usb-copy","in","THE-NHO","Nhap","DCIM"); j=wait(); t("usb chep vao",j["state"]=="done" and j["files"]==2 and open(S+"/Nhap/DCIM/100/a.jpg","rb").read()==b"1"*3000000 and sorted(os.listdir(S+"/Nhap/DCIM"))==["100"]); t("giu ngay",abs(os.stat(S+"/Nhap/DCIM/100/b.jpg").st_mtime-os.stat(U+"/DCIM/100/b.jpg").st_mtime)<2)
open(U+"/DCIM/100/c.jpg","wb").write(b"3"); J("usb-copy","in","THE-NHO","Nhap","DCIM"); j=wait(); t("chep lai chi them file moi",j["skip"]==2 and sorted(os.listdir(S+"/Nhap/DCIM/100"))==["a.jpg","b.jpg","c.jpg"])
open(U+"/DCIM/100/b.jpg","wb").write(b"khac noi dung"); J("usb-copy","in","THE-NHO","Nhap","DCIM"); wait(); t("khong ghi de file khac",open(S+"/Nhap/DCIM/100/b.jpg","rb").read()==b"2"*10 and os.path.exists(S+"/Nhap/DCIM/100/b (2).jpg"))
J("usb-copy","in","THE-NHO","Nhap",""); j=wait(); t("chep ca o",os.path.isdir(S+"/Nhap/THE-NHO/rong") and j["state"]=="done"); deny("usb vao immich","usb-copy","in","THE-NHO","immich_data","DCIM"); deny("usb vao immich hoa","usb-copy","in","THE-NHO","IMMICH_data","DCIM"); deny("usb chieu la","usb-copy","x","THE-NHO","","DCIM")
J("usb-copy","out","THE-NHO","","immich_data"); j=wait(); t("anh immich chep ra",j["state"]=="done" and j["files"]>0 and os.path.isdir(U+"/immich_data")); t("immich nguyen ven sau usb",snap()==A)
open(U+"/to.bin","wb").truncate(min(20<<30,int(__import__("shutil").disk_usage(S).free*.85))); J("usb-copy","in","THE-NHO","Nhap","to.bin"); time.sleep(.6); deny("hai lan chep","usb-copy","in","THE-NHO","Nhap","DCIM"); deny("thao khi dang chep","usb-eject","THE-NHO"); J("job-stop"); j=wait(); t("huy sach",j["state"]=="cancel" and not [x for x in os.listdir(S+"/Nhap") if x.startswith(".dang") or x=="to.bin"]); J("job-clear"); t("xoa trang thai",J("job")=={}); J("usb-eject","THE-NHO")
open(S+"/immich_data/library/.immich","w").write("x"); os.makedirs(S+"/immich_data/library/u1"); open(S+"/immich_data/library/u1/m.jpg","w").write("m"); open(S+"/Chia-se/moi.jpg","w").write("moi")
deny("khoa: xoa",*["trash",I+"/library/u1/m.jpg"]); t("mo khoa",J("immich","1")["open"]>0 and J("ls",I)["locked"]==False and J("ls","")["open"]>0)
for c in (["trash",I],["trash","IMMICH_data/library"],["rename",I,"x"],["rename",I+"/library","x"],["move","Chia-se",I+"/upload"],["trash",I+"/library/.immich"],["rename",I+"/library/.IMMICH","y"],["smb-set","Anh",I,"0"],["smb-set","Anh",I+"/library/u1","0"],["link-add","t",I+"/library/u1","1"],["trash","Chia-se/../immich_data/library"]): deny("mo khoa van chan "+" ".join(c),*c)
J("copy",I+"/library/u1","Chia-se/moi.jpg"); J("rename",I+"/library/u1/m.jpg","n.jpg"); J("put",I+"/library/u1","g.txt","2",inp=b"hi"); t("them va doi ten",sorted(os.listdir(S+"/immich_data/library/u1"))==["g.txt","moi.jpg","n.jpg"])
J("trash",I+"/library/u1/n.jpg"); b=[x["id"] for x in J("bin")["items"] if x["n"]=="n.jpg"]; J("immich","0"); t("khoa lai",J("ls",I)["locked"]); deny("khoa: khoi phuc","restore",b[0]); deny("khoa: ghi","mkdir",I+"/library/u1","z"); J("immich","1"); J("restore",b[0]); t("khoi phuc dung cho",os.path.exists(S+"/immich_data/library/u1/n.jpg"))
open(T+"/run/immich-mo","w").write("1"); deny("het gio thi khoa","trash",I+"/library/u1/n.jpg"); open(T+"/run/immich-mo","w").write("99999999999"); deny("gio gia thi khoa","trash",I+"/library/u1/n.jpg"); open(T+"/run/immich-mo","w").write("abc"); deny("file hong thi khoa","trash",I+"/library/u1/n.jpg")
shutil.rmtree(T); print(f"{ok} dat, {bad} hong"); sys.exit(bool(bad))
