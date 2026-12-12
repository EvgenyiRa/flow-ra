'use strict';
const query=require('../db_apis/query.js'),
      configs=require('../configs/configs.js');

//Конкурирующая запись сообщения удаляет ту же строку в своём SQL.
//После сбоя при удалении файл остаётся в очереди. Повторная отправка сообщения уже запрещена.
const cleanup=async ()=>{
  const rows=await query.find0({
    sql:`WITH expired AS (
      SELECT ticket FROM chat_pending_uploads
       WHERE expires_at<=now() AND (retry_at IS NULL OR retry_at<=now())
       ORDER BY expires_at LIMIT 32 FOR UPDATE SKIP LOCKED
    )
    UPDATE chat_pending_uploads p SET retry_at=now()+interval '1 minute'
      FROM expired e WHERE p.ticket=e.ticket RETURNING p.ticket,p.group_id,p.files`
  });
  if (!rows.length) {
    return;
  }
  const path=rows.flatMap(row=>row.files.map(file=>
    `${String(row.group_id).slice(0,2)}/${row.group_id}/${file.t}/${file.k}`));
  const res=await fetch(configs.filesServer+'/files/del',{
    method:'POST',
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({path}),
    signal:AbortSignal.timeout(15000)
  });
  const data=await res.json();
  if ((!res.ok) || ((data?.result!=='ok') && (data?.code!==-7))) {
    throw new Error('Ошибка удаления временных файлов');
  }
  await query.find0({
    sql:'DELETE FROM chat_pending_uploads WHERE ticket=ANY($1::text[]) AND retry_at IS NOT NULL',
    params:[rows.map(row=>row.ticket)]
  });
};

const run=async ()=>{
  try {
    await cleanup();
  } catch (err) {
    console.error('Очистка вложений',err.message);
  } finally {
    setTimeout(run,5000).unref();
  }
};
module.exports={run,cleanup};
