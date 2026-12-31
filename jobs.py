from assistant_ai import analyze,cli,mutex,running
import threading,json,time,soundfile as sf

def history(folder):
    file=folder/'assistant.json'
    return json.loads(file.read_text(encoding='utf8')) if file.exists() else []

def busy(folder):
    return running.get(folder,{}).get('busy',False)

def work(folder,d,job):
    try:
        answer=analyze(folder,d,job)
        with mutex:
            if job['cancel']:raise ValueError('已取消')
            rows=history(folder)
            d.pop('previous')
            rows.append(dict(**d,**answer,created=int(time.time())))
            temp=folder/'assistant.tmp'
            temp.write_text(json.dumps(rows,ensure_ascii=False),encoding='utf8')
            temp.replace(folder/'assistant.json')
            job['phase']='分析完成'
    except Exception as e:
        job['phase']='已取消' if job['cancel'] else '分析失败 · '+str(e)[:240]
    finally:job['busy']=False

def request(folder,d=None):
    with mutex:
        job=running.get(folder,{})
        if d is None:
            return dict(available=bool(cli()),phase=job.get('phase',''),busy=busy(folder),rows=[] if busy(folder) else history(folder))
        if d.get('cancel'):
            job['cancel']=True
            return {}
        if not cli():raise ValueError('找不到 Codex CLI')
        if any(x['busy'] for x in running.values()):raise ValueError('已有选区在分析，请等待完成')
        a,b=int(d['a']),int(d['b'])
        if not (folder/'complete').exists() or not (0<=a<b<=sf.info(folder/'Original.wav').frames and 4410<=b-a<=44100*20):
            raise ValueError('请先完成分轨，并选择 0.1 至 20 秒')
        previous=[r for r in history(folder) if r['a']==a and r['b']==b][-4:]
        context=dict(a=a,b=b,previous=previous,question=str(d['question'])[:1200],settings=str(d['settings'])[:240])
        running[folder]=job=dict(busy=True,cancel=False,phase='准备选区')
        threading.Thread(target=work,args=(folder,context,job),daemon=True).start()
        return {}
