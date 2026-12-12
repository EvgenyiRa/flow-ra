'use strict';
const redis = require('../../services/redis.js'),
      workParams = require('../../forApi/workParams.js'),
      randomBytes=require('crypto').randomBytes,
      query = require('../../db_apis/query.js'),
      configs = require('../../configs/configs.js'),
      common = require('../../services/common.js'),
      {msg} = require('../../forApi/i18n.js');

module.exports=async (params,authKey)=> {
    /*console.log('params',params);
    console.log('authKey',authKey);*/
    let result={err:'srv.unexpectedDb'},
        keyLock=null,
        lockToken=null;
    if ((typeof params==='object') && (params!==null) && (typeof authKey==='string')) {
      try {        
        const user=await common.getUserRedis(authKey);
        if (user!==false) {
          var validParamsKeys=['typeAction','groupType','groupName','groupDesc','groupIsPublicPrivate','groupSysname'];
          if (params?.typeAction==='edit') {
            validParamsKeys.push('groupId');  
          }
          //символы названия/описания - по языку интерфейса сессии
          var validParams=workParams.getParamsCheck(validParamsKeys,JSON.parse(user.json).lang);
          var resCheckParams=workParams.check(params,validParams);
          if (!resCheckParams.prOk) {
            console.log(resCheckParams);                
            return {err:'srv.paramsContentError'};
          }
          const userObj=JSON.parse(user.json);
          const isAdd=(params.typeAction==='add');
          //популярные имена из chat_groups_reserved_names заняты для всех (регистр, ё/е, пробелы, "_" и "-" не учитываются - chat_name_norm);
          //при изменении можно оставить имя, которое у этой группы уже было (создана до пополнения списка);
          //системное имя приватной группы генерирует сервер - не проверяется.
          //проверка до блокировки и до расхода ключа groupPrivateHashOne - отказ не меняет ссылку, показанную в форме
          const isPublic=(resCheckParams.val.groupIsPublicPrivate!==0);
          const resReserved=await query.find0({
            params:[
              resCheckParams.val.groupName,//1
              (isPublic)?resCheckParams.val.groupSysname:null,//2
              (isAdd)?0:resCheckParams.val.groupId//3
            ],
            sql:`With oldG as (
                   Select g.name,
                          g.sysname
                     From chat_groups g
                    Where g.id=$3
                      and g.creator_id=${userObj.id}
                 )
                 Select exists(Select 1
                                 From chat_groups_reserved_names r
                                Where chat_name_norm(r.name)=chat_name_norm($1)
                                  and not exists(Select 1 From oldG Where chat_name_norm(oldG.name)=chat_name_norm($1))) is_name,
                        exists(Select 1
                                 From chat_groups_reserved_names r
                                Where chat_name_norm(r.sysname)=chat_name_norm($2)
                                  and not exists(Select 1 From oldG Where chat_name_norm(oldG.sysname)=chat_name_norm($2))) is_sysname`
          });
          const isNameRes=(resReserved[0]?.is_name===true),
                isSysnameRes=(resReserved[0]?.is_sysname===true);
          if ((isNameRes) || (isSysnameRes)) {
            const resParams={name:resCheckParams.val.groupName,sysname:resCheckParams.val.groupSysname};
            return {err:msg((isNameRes && isSysnameRes)?'srv.reservedBoth':((isNameRes)?'srv.reservedName':'srv.reservedSysname'),resParams)};
          }
          //лимит групп и каналов (в сумме), созданных пользователем; 0 - без ограничения
          //в dev горячая перезагрузка перечитывает только файлы api, configs.js может остаться старым без ключа -> 10 по умолчанию
          const maxGroups=(Number.isInteger(configs.maxGroupsPerUser) && (configs.maxGroupsPerUser>=0))?configs.maxGroupsPerUser:10;
          if (isAdd && (maxGroups>0)) {
            //блокировка: параллельные запросы одного пользователя не должны обойти лимит
            lockToken=randomBytes(16).toString('hex');
            const lockRes=await redis.client.sendCommand(['SET', 'setGroupAddLock'+userObj.id, lockToken, 'NX','EX', '10']);
            if (lockRes!=='OK') {
              return {err:'srv.groupCreateBusy'};
            }
            keyLock='setGroupAddLock'+userObj.id;
          }
          if (resCheckParams.val.groupIsPublicPrivate===0) {
            //могло пройти много времени и ключ уничтожен
            const keyR='groupPrivateHashOne'+userObj.authId;
            if (!await redis.client.exists(keyR)) {
              resCheckParams.val.groupSysname=randomBytes(16).toString('hex');          
            }
            else {
              resCheckParams.val.groupSysname=await redis.client.get(keyR); 
              await redis.client.del(keyR); 
            }
          }  
          var paramsDB=[
            resCheckParams.val.groupName,//1
            resCheckParams.val.groupDesc,//2
            resCheckParams.val.groupIsPublicPrivate,//3
            resCheckParams.val.groupSysname//4
          ]
          if (isAdd) {
            paramsDB.push(resCheckParams.val.groupType);//5
            paramsDB.push(maxGroups);//6
          }
          else if (params.typeAction==='edit') {
            paramsDB.push(resCheckParams.val.groupId);//5
          }  
          var resDB=await query.find0({
            params:paramsDB,
            sql:(isAdd)?
                 `With cGroup as (
                    Select count(1) cnt
                      From chat_groups g
                     Where g.creator_id=${userObj.id}
                       AND g.type in (2,3)
                       and g.status=1
                  ),
                  insGroup as (
                    INSERT INTO chat_groups ("name", insdate, "type", status, creator_id, sysname, "desc", is_public)
                    Select $1, 
                           CURRENT_TIMESTAMP, 
                           $5, 
                           1, 
                           ${userObj.id}, 
                           $4, 
                           $2, 
                           $3::bool
                      From cGroup
                     Where ($6::int=0 OR cGroup.cnt<$6::int)
                     RETURNING *
                  ),
                  insGL as (
                    INSERT INTO chat_logs(user_id, action, params_new, params_old, insdate, tab_name, auth_id)                            
                    SELECT ${userObj.id},
                            'add',
                            to_jsonb(insGroup),
                            null::jsonb,                                                                            
                            CURRENT_TIMESTAMP,
                            'chat_groups',
                            ${userObj.authId}
                      From insGroup
                  ),
                  /*добавляем в члены группы и админы*/
                  insGM as (
                    INSERT INTO chat_groups_members(chat_groups_id, user_id, insdate, status, creator_id)
                    Select id,
                           ${userObj.id},
                           CURRENT_TIMESTAMP,
                           1,
                           ${userObj.id} 
                      From insGroup
                    RETURNING *
                  ),
                  insGML as (
                    INSERT INTO chat_logs(user_id, action, params_new, params_old, insdate, tab_name, auth_id)                            
                    SELECT ${userObj.id},
                            'add',
                            to_jsonb(insGM),
                            null::jsonb,                                                                            
                            CURRENT_TIMESTAMP,
                            'chat_groups_members',
                            ${userObj.authId}
                      From insGM
                  ),
                  insGA as (
                    INSERT INTO chat_groups_admin(chat_groups_id, user_id)
                    Select id,
                           ${userObj.id} 
                      From insGroup
                    RETURNING *  
                  ),
                  insGAL as (
                    INSERT INTO chat_logs(user_id, action, params_new, params_old, insdate, tab_name, auth_id)                            
                    SELECT ${userObj.id},
                            'add',
                            to_jsonb(insGA),
                            null::jsonb,                                                                            
                            CURRENT_TIMESTAMP,
                            'chat_groups_admin',
                            ${userObj.authId}
                      From insGA
                  )
                  SELECT g.id,
                         g.name fio,
                         g.sysname login, 
                         null email, 
                         case when g.is_public=true then '1' else '0' end phone,
                         g.id chat_groups_id,
                         g.insdate group_insdate,
                         g.type chat_groups_type,
                         g.status chat_groups_status,
                         g.creator_id chat_groups_creator_id,
                         true is_chat_groups_admin
                    From insGroup g`
                :`With oldG as (
                    Select *
                      From chat_groups
                     Where id=$5
                       and creator_id=${userObj.id} 
                  ),
                  updG as (
                    Update chat_groups 
                       Set name=$1, 
                           sysname=$4, 
                           "desc"=$2, 
                           is_public=$3::bool
                     Where id=$5
                       and creator_id=${userObj.id}
                    RETURNING *
                  ),
                  insGL as (
                    INSERT INTO chat_logs(user_id, action, params_new, params_old, insdate, tab_name, auth_id)                            
                    SELECT ${userObj.id},
                            'edit',
                            to_jsonb(updG),
                            to_jsonb(oldG),                                                                            
                            CURRENT_TIMESTAMP,
                            'chat_groups',
                            ${userObj.authId}
                      From oldG
                      JOIN updG on 1=1
                  )
                  SELECT g.id,
                         g.name fio,
                         g.sysname login, 
                         null email, 
                         case when g.is_public=true then '1' else '0' end phone,
                         g.id chat_groups_id,
                         g.insdate group_insdate,
                         g.type chat_groups_type,
                         g.status chat_groups_status,
                         g.creator_id chat_groups_creator_id,
                         true is_chat_groups_admin
                    From updG g`
          })
          if (resDB.length===0) {
            //add: пустой ответ только при превышении лимита; edit: нет группы или пользователь не создатель
            return {err:(isAdd)?msg('srv.groupLimit',{n:maxGroups}):'srv.groupNoRights'};
          }
          return {ok:true,data:resDB[0]};
        }
      } catch (err) {
        console.log(err);
      } finally {
        if ((keyLock!==null) && (lockToken!==null)) {
          try {
            await redis.client.eval("if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('DEL',KEYS[1]) else return 0 end",{keys:[keyLock],arguments:[lockToken]});
          } catch (err) {
            console.log(err);
          }
        }
      }
    }
    return result;
}
