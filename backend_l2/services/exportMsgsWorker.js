'use strict';
//Поток (worker_threads) выгрузки переписки в CSV - пул и задания: services/exportMsgs.js, метод forms.admin.users.exportMsgs.
//Данные читаются порциями по id (keyset: id>последнего, ORDER BY id LIMIT) - память ограничена порцией, нет долгой транзакции
//и курсора; следующая порция запрашивается, только когда предыдущая ушла дальше (обратное давление до браузера).
//Поток: порции -> CSV (UTF-8 с BOM, ";") -> gzip -> тело POST /export/push в процесс export l1; он передаёт его в скачивание браузера.
//Управление от l1 - строки ответа на POST: ready (принят, ждёт браузер), go (браузер начал скачивание),
//done (браузер получил всё), timeout/abort (скачивание не началось/прервано)
const {parentPort}=require('worker_threads'),
      http=require('http'),
      zlib=require('zlib'),
      {Readable,pipeline}=require('stream'),
      {Client}=require('pg'),
      configs=require('../configs/configs.js'),
      exportLabels=require('../forApi/exportLabels.js');

//строк в порции; ожидание ответа l1 "ready"; ожидание начала скачивания "go" (l1 ждёт браузер 60 с); лимит одного запроса порции
const batchSize=2000,
      readyTimeoutMs=15000,
      goTimeoutMs=90000,
      statementTimeoutMs=120000;

//столбцы CSV: значение из строки запроса, признак текста пользователей (защита от формул); заголовки и подписи типов -
//job.labels (forApi/exportLabels.js, на языке пользователя) в том же порядке
const getColumns=(L)=>[
  [(r)=>r.id],
  [(r)=>r.insdate],
  [(r)=>L.chatTypes[r.gtype]],
  [(r)=>r.gid],
  [(r)=>r.gname,true],
  [(r)=>r.autor_id],
  [(r)=>r.login,true],
  [(r)=>r.fio,true],
  [(r)=>(L.msgTypes[r.type] ?? r.type)],
  [(r)=>r.txt,true],
  [(r)=>r.upddate],
  [(r)=>L.stages[r.stage]],
  [(r)=>L.parentTypes[r.parent_type]],
  [(r)=>r.parent_id]
].map((el,ind)=>[L.cols[ind],...el]);

//ячейка CSV (RFC 4180, разделитель ";"). Текст пользователей, начинающийся с = + - @ (таб, CR), Excel выполнил бы
//как формулу (в т.ч. в кавычках) - такой ячейке добавляется апостроф в начале
const csvCell=(value,isText)=>{
  if ((value===null) || (value===undefined)) {
    return '';
  }
  let s=String(value);
  if ((isText) && (/^[=+\-@\t\r]/.test(s))) {
    s="'"+s;
  }
  if (/[";\r\n]/.test(s)) {
    s='"'+s.replace(/"/g,'""')+'"';
  }
  return s;
}
const csvLine=(cells)=>cells.join(';')+'\r\n';

//запрос порции: $1 - id последней выгруженной строки, $2 - размер порции, дальше - параметры условий
const getSql=(job)=>{
  const values=[],
        conds=['m.id>$1'];
  const add=(v)=>{
    values.push(v);
    return '$'+(values.length+2);
  };
  if (job.scope==='user') {
    //чаты пользователя: личные - всегда (участники контакта хранятся со status NULL, chat.contactAdd), группы/каналы - участник
    //(1; 6 - участник, которому предложено стать админом) или вышедший/удалённый (4 - его прежняя переписка);
    //и его сообщения в остальных чатах
    const p=add(job.id);
    conds.push(`(m.chat_groups_id IN (SELECT gm.chat_groups_id
                                        FROM chat_groups_members gm
                                        JOIN chat_groups g2 ON g2.id=gm.chat_groups_id
                                       WHERE gm.user_id=${p}
                                         AND (g2.type=1 OR gm.status IN (1,4,6)))
                 OR m.autor_id=${p})`);
  }
  else if (job.scope==='group') {
    conds.push(`m.chat_groups_id=${add(job.id)}`);
  }
  else if (job.scope==='allUsers') {
    conds.push('g.type=1');
  }
  else if (job.scope==='allGroups') {
    conds.push('g.type=2');
  }
  else if (job.scope==='allChannels') {
    conds.push('g.type=3');
  }
  //границы дат - в часовом поясе сеанса (configs.timeZone)
  if (typeof job.dateFrom==='string') {
    conds.push(`m.insdate>=${add(job.dateFrom)}::date`);
  }
  if (typeof job.dateTo==='string') {
    conds.push(`m.insdate<(${add(job.dateTo)}::date+1)`);
  }
  //LEFT JOIN chat_groups: сообщения удалённого из БД чата тоже выгружаются (кроме выгрузок по типу чата).
  //Название личного чата - участники "ФИО (логин)"
  const text=`SELECT m.id,
                     to_char(m.insdate,'YYYY-MM-DD HH24:MI:SS') insdate,
                     g.type gtype,
                     m.chat_groups_id gid,
                     CASE WHEN g.type=1
                          THEN (SELECT string_agg(u2.fio||' ('||u2.login||')',' - ' ORDER BY u2.user_id)
                                  FROM chat_groups_members gm2
                                  JOIN rep_users u2 ON u2.user_id=gm2.user_id
                                 WHERE gm2.chat_groups_id=m.chat_groups_id)
                          ELSE g.name
                     END gname,
                     m.autor_id,
                     u.login,
                     u.fio,
                     m.type,
                     m.txt,
                     to_char(m.upddate,'YYYY-MM-DD HH24:MI:SS') upddate,
                     m.stage,
                     m.parent_type,
                     m.parent_id
                FROM chat_msgs m
                LEFT JOIN chat_groups g ON g.id=m.chat_groups_id
                LEFT JOIN rep_users u ON u.user_id=m.autor_id
               WHERE ${conds.join(' AND ')}
               ORDER BY m.id
               LIMIT $2`;
  return {text,values};
}

//содержимое файла: BOM + заголовок, затем по куску на порцию строк. Генератор вызывается, только когда поток
//готов принять следующий кусок; при обрыве (destroy) - return(), запросы прекращаются
async function* csvChunks(client,job,stat) {
  const columns=getColumns(exportLabels.clean(job.labels));
  const head=Buffer.from('﻿'+csvLine(columns.map(el=>csvCell(el[0]))),'utf8');
  stat.bytes+=head.length;
  yield head;
  const sql=getSql(job);
  let lastId='0';
  for (;;) {
    const res=await client.query({text:sql.text,values:[lastId,batchSize,...sql.values]});
    if (res.rows.length===0) {
      break;
    }
    let out='';
    for (const r of res.rows) {
      out+=csvLine(columns.map(el=>csvCell(el[1](r),el[2]===true)));
    }
    stat.rows+=res.rows.length;
    lastId=res.rows[res.rows.length-1].id;
    const chunk=Buffer.from(out,'utf8');
    //размер CSV до сжатия
    stat.bytes+=chunk.length;
    yield chunk;
    if (res.rows.length<batchSize) {
      break;
    }
  }
}

const jobs=new Map();

const runJob=async (job)=>{
  const stat={rows:0,bytes:0},
        post=(msg)=>parentPort.postMessage({jobId:job.jobId,...msg});
  let client,
      req,
      timer,
      isReady=false,
      isGo=false,
      finished=false;
  //окончание задания (один раз): освобождение соединений, итог - в основной поток
  const finish=(ok,err)=>{
    if (finished) {
      return;
    }
    finished=true;
    clearTimeout(timer);
    jobs.delete(job.jobId);
    if ((!ok) && (!!req) && (!req.destroyed)) {
      req.destroy();
    }
    if (!!client) {
      client.end().catch(()=>{});
    }
    if ((!isReady) && (!ok)) {
      post({type:'error',err:err || 'srv.exportNotStarted'});
    }
    post({type:'done',ok,err,rows:stat.rows,bytes:stat.bytes});
  };
  jobs.set(job.jobId,{abort:(reason)=>finish(false,reason)});
  try {
    //соединение с БД - до запроса в l1: недоступная БД - понятная ошибка администратору, а не сбой скачивания
    client=new Client({
      host:configs.database.pool.host,
      port:configs.database.pool.port,
      user:configs.database.pool.user,
      password:configs.database.pool.password,
      database:configs.database.pool.database,
      connectionTimeoutMillis:10000,
      statement_timeout:statementTimeoutMs,
      application_name:'flow-ra_export_msgs'
    });
    client.on('error',(err)=>finish(false,'DB: '+err.message));
    await client.connect();
    try {
      await client.query(`SELECT set_config('TimeZone',$1,false)`,[configs.timeZone]);
    } catch (err) {
      console.error('Выгрузка переписки: часовой пояс',configs.timeZone,err.message);
    }
    if (finished) {
      return;
    }
    const url=new URL(job.l1Url);
    req=http.request({
      hostname:url.hostname,
      port:url.port,
      path:'/export/push',
      method:'POST',
      agent:false,
      headers:{
        'Content-Type':'application/octet-stream',
        //ключ - в заголовке, а не в адресе (адреса пишутся в журналы)
        'X-Export-Key':job.fileKey
      }
    });
    req.on('error',(err)=>finish(false,'l1: '+err.message));
    req.setTimeout(120000,()=>finish(false,'l1: socket timeout'));
    const startStream=()=>{
      isGo=true;
      clearTimeout(timer);
      const source=Readable.from(csvChunks(client,job,stat),{objectMode:false}),
            chain=[source];
      if (job.gzip!==false) {
        chain.push(zlib.createGzip());
      }
      chain.push(req);
      pipeline(...chain,(err)=>{
        if (err) {
          finish(false,'stream: '+err.message);
        }
        //успех - после подтверждения l1 (done): браузер получил весь файл
      });
    };
    const onLine=(line)=>{
      if ((line==='ready') && (!isReady)) {
        isReady=true;
        post({type:'ready'});
        clearTimeout(timer);
        timer=setTimeout(()=>finish(false,'srv.exportDlNotStarted'),goTimeoutMs);
      }
      else if ((line==='go') && (isReady) && (!isGo)) {
        startStream();
      }
      else if (line==='done') {
        finish(true);
      }
      else if ((line==='timeout') || (line==='abort')) {
        finish(false,(line==='timeout')?'srv.exportDlNotStarted':'srv.exportDlAborted');
      }
    };
    req.on('response',(res)=>{
      if (res.statusCode!==200) {
        res.resume();
        finish(false,`srv.exportL1Rejected|${JSON.stringify({code:res.statusCode})}`);
        return;
      }
      res.setEncoding('utf8');
      let buf='';
      res.on('data',(chunk)=>{
        buf+=chunk;
        let i;
        while ((i=buf.indexOf('\n'))>-1) {
          const line=buf.substring(0,i).trim();
          buf=buf.substring(i+1);
          onLine(line);
        }
      });
      res.on('error',(err)=>finish(false,'l1: '+err.message));
      res.on('close',()=>finish(false,'srv.exportL1Closed'));
    });
    timer=setTimeout(()=>finish(false,'srv.exportL1NoAnswer'),readyTimeoutMs);
    //заголовки - сразу: l1 отвечает ready, не дожидаясь тела
    req.flushHeaders();
  } catch (err) {
    finish(false,err.message);
  }
}

parentPort.on('message',(msg)=>{
  if ((msg?.type==='job') && (!jobs.has(msg.jobId))) {
    runJob(msg);
  }
  else if (msg?.type==='abort') {
    jobs.get(msg.jobId)?.abort('srv.exportCanceled');
  }
});
