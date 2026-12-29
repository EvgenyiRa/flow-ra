'use strict';
const {decode}=require('msgpackr'),
      redis=require('../services/redis.js'),
      api=require('../services/apiRelay.js').api,
      {getFilesKey}=require('../services/common.js'),
      multipart=require('../services/multipart.js');

const result=(raw)=>(raw instanceof Uint8Array)?decode(raw).data:null;
module.exports=(group)=>async (req,res)=>{
  const {token,groupid}=req.headers,
        groupId=Number(groupid);
  let id;
  try {
    if ((typeof token!=='string') || (!token) || (getFilesKey(req)!==token)
        || ((group) && ((!Number.isSafeInteger(groupId)) || (groupId<=0)))) {
      throw new Error('Некорректный запрос');
    }
    const user=JSON.parse(await redis.client.get('usr_'+token));
    if (!user?.id) {
      throw new Error('Нет сессии');
    }
    id=result((group)?await api.chat.setPhotoGroup(groupId,token):await api.chat.setPhotoUser(token));
    if ((!Number.isSafeInteger(id)) || (id<=0)) {
      throw new Error('Отказ сохранения фотографии');
    }
    const dir=(group)?'groupphoto/'+groupId:'userphoto/'+user.id;
    const files=await multipart(req,{
      limit:40*1024*1024,
      count:2,
      prepare:(name)=>{
        if ((name!=='origin') && (name!=='mini')) {
          throw new Error('Неверное имя части фотографии');
        }
        return {path:dir+((name==='mini')?'/mini/':'/')+id};
      },
      validate:(item,mime)=>{
        if (!mime?.startsWith('image/')) {
          throw new Error('Ожидалось изображение');
        }
        return item;
      }
    });
    if (files.length!==2) {
      throw new Error('Не получена пара изображений');
    }
    res.writeHead(200).end(String(id));
  } catch (err) {
    console.error('Ошибка загрузки фото',err.message);
    if ((Number.isSafeInteger(id)) && (id>0)) {
      try {
        const deleted=result((group)?await api.chat.delPhotoGroup(id,token):await api.chat.delPhotoUser(id,token));
        if (!deleted?.ok) {
          console.error('Не удалось удалить фото',id);
        }
      } catch (e) {
        console.error('Ошибка удаления фото',e.message);
      }
    }
    if ((!res.destroyed) && (!res.headersSent)) {
      res.writeHead(400).end();
    }
  }
};
