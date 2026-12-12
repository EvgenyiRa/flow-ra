'use strict';
const query = require('../../db_apis/query.js'),
      common = require('../../services/common.js'),
      getSqlUserBroadcast = require('../../forApi/getSqlUserBroadcast.js');

module.exports=async (params,authKey,isSystem,...others)=> {
    /*console.log('params',params);
    console.log('authKey',authKey);*/
    var result={};
    const typeAccess={
      1:'t',
      2:'v',
      3:'a',
      6:'o',
      7:'m',
      8:'s',
      9:'sd',
      10:'sa',
      11:'sda',
      12:'s3'
    },
    typeMedia={
      2:'v',
      3:'a',
      6:'o'  
    };
    if ((typeof params==='object') && (params!==null) && (typeof params['groupId']==='number') &&
        (((typeof params['txt']==='string') && (params['txt'].length<=4000) && (typeof params['type']==='number') && (typeAccess.hasOwnProperty(params['type'])))
          || ((typeof params['isDel']==='number') && (params['isDel']===1))
        )
        && (typeof authKey==='string')
        //0 - новое сообщение, иначе id изменяемого/удаляемого (отрицательное попадало в ветку изменения с id=$3=type)
        && (Number.isInteger(params['edit'])) && (params['edit']>=0)
        && (others.length===0)
       )
    {
      try {
        const user=await common.getUserRedis(authKey);
        if (user!==false) {
          if ((params['type']>=8) && (isSystem!==true)) {
            return result;
          }
          const userObj=JSON.parse(user.json);
          //проверка JSON геометки (type=7): координаты - конечные числа, необязательная подпись t - строка
          const normMapTxt=(raw)=>{
            try {
              const obj=JSON.parse(raw);
              if ((typeof obj!=='object') || (obj===null) || (!Array.isArray(obj.p)) || (obj.p.length<2)
                  || (obj.p.some(v=>((typeof v!=='number') && ((typeof v!=='string') || (!v.trim())))))
                  || (!Number.isFinite(+obj.p[0])) || (!Number.isFinite(+obj.p[1]))
                  || (Math.abs(+obj.p[0])>90) || (Math.abs(+obj.p[1])>180)
                  || ((obj.t!==undefined) && (typeof obj.t!=='string'))) {
                return null;
              }
              const clean=(typeof obj.t==='string')?{p:[+obj.p[0],+obj.p[1]],t:obj.t}:{p:[+obj.p[0],+obj.p[1]]};
              const str=JSON.stringify(clean);
              return (str.length<=4000)?str:null;
            } catch (err) {
              return null;
            }
          };
          let hasUpload=false;
          const paramsDB=(params.hasOwnProperty('isDel'))?[params['groupId']]:[params['txt'],params['groupId']];
          const isEditTxt=((params.edit>0) && (!params.hasOwnProperty('isDel')));
          if (isEditTxt) {
            //изменять можно только текст (1, 7 - метка на карте) и подпись к файлам (6). У видео/аудио (2, 3) txt - ключ файла,
            //у файлов - их ключи: по ним files/get строит путь на файловом сервере, подмена дала бы чтение чужих/любых файлов.
            //Тип берём из БД (при правке подписи к файлам клиент присылает type=1)
            const resOld=await query.find0({
              params:[params.edit,params.groupId],
              sql:`select type,
                          txt
                     from chat_msgs
                    where id=$1
                      and chat_groups_id=$2
                      and autor_id=${userObj.id}
                      and stage=1`
            });
            const typeOld=(resOld.length>0)?+resOld[0].type:null;
            if ([1,6,7].indexOf(typeOld)<0) {
              return result;
            }
            if (typeOld===6) {
              //от клиента - только подпись, список файлов - прежний (из БД)
              let txtNew=params.txt;
              try {
                const msgNew=JSON.parse(params.txt);
                if (typeof msgNew?.txt==='string') {
                  txtNew=msgNew.txt;
                }
              } catch (err) {
                //не JSON - вся строка и есть подпись
              }
              paramsDB[0]=JSON.stringify({
                txt:txtNew,
                files:JSON.parse(resOld[0].txt).files
              });
              if (paramsDB[0].length>4000) {
                return result;
              }
            }
            else if (typeOld===7) {
              const mapTxt=normMapTxt(params.txt);
              if (mapTxt===null) {
                return result;
              }
              paramsDB[0]=mapTxt;
            }
          }
          if (params.edit>0) {
            paramsDB.push(params.edit);
          }
          else {
            if (params['type']===7) {
              const mapTxt=normMapTxt(params['txt']);
              if (mapTxt===null) {
                return result;
              }
              paramsDB[0]=mapTxt;
            }
            paramsDB.push(params['type']);
            if ((typeMedia.hasOwnProperty(params['type'])) && (params.edit===0)) {
              //Ключ загрузки проверяется повторно при вставке, в той же транзакции.
              let redisKey,
                  msgObj;
              if (typeMedia[params['type']]==='o') {
                msgObj=JSON.parse(params['txt']);
                if ((typeof msgObj!=='object') || (msgObj===null) || ((msgObj.txt!==undefined) && (typeof msgObj.txt!=='string'))) {
                  return [];
                }
                redisKey=msgObj.redisKey;
              }
              else {
                redisKey=params['txt'];                  
              }
              if ((typeof redisKey!=='string') || (!/^[0-9a-f]{48}$/.test(redisKey))) {
                return [];
              }
              const pending=await query.find0({
                sql:`SELECT files FROM chat_pending_uploads
                      WHERE ticket=$1 AND group_id=$2 AND user_id=$3
                        AND retry_at IS NULL AND expires_at>clock_timestamp()`,
                params:[redisKey,params.groupId,userObj.id]
              });
              const files=pending[0]?.files;
              if ((!Array.isArray(files)) || (!files.length) || (files[0].t!==typeMedia[params.type])) {
                return [];
              }
              paramsDB.push(redisKey);
              hasUpload=true;
              if ((files.length===1) && ((files[0].t==='v') || (files[0].t==='a'))) {
                paramsDB[0]=files[0].k; 
              }
              else if (files[0].t==='o') {
                paramsDB[0]=JSON.stringify({
                  ...(typeof msgObj.txt==='string'?{txt:msgObj.txt}:{}),
                  files
                });
                if (paramsDB[0].length>4000) {
                  return [];
                }
              }
              else {
                return [];  
              }
            }
            if (params.hasOwnProperty('parentId')) {
              if ((!Number.isInteger(params['parentId'])) || (params['parentId']<=0)
                  || ((params['parentTypeSend']!==1) && (params['parentTypeSend']!==2))) {
                return result;
              }
              paramsDB.push(params['parentId']);
              paramsDB.push(params['parentTypeSend']);
            }
          }          
          const context = {
            params:paramsDB,
            //проверяем принадлежность к группе перед добавлением сообщения
            sql:`WITH group_info as (
                    Select gm.chat_groups_id,
                           gm.user_id,
                           g.type chat_groups_type,
                           g.name chat_groups_name
                      from chat_groups_members gm
                      join chat_groups g
                        on g.id=gm.chat_groups_id
                       and g.status=1/*только в активные группы можно слать сообщения*/
                      left join chat_groups_admin ga
                        on ga.chat_groups_id=g.id
                       and ga.user_id=${userObj.id}/*проверка принадлежности к админам*/
                       and ga.status=1   
                     where gm.user_id=${userObj.id}
                       and gm.chat_groups_id=$2
                       and (g.type=1 or (${(isSystem===true)?'true':'false'}) or (gm.status in (1,6) and g.type=2) or (g.type=3 and ga.id is not null))/*можно писать только в подтвержденные группы, в каналы - только админы*/                        
                  ),
                  ${(hasUpload)?`claimed AS (
                     DELETE FROM chat_pending_uploads
                      WHERE ticket=$4 AND group_id=$2 AND user_id=${userObj.id}
                        AND expires_at>clock_timestamp() AND retry_at IS NULL
                        AND EXISTS (SELECT 1 FROM group_info)
                      RETURNING ticket
                  ),`:''}
                  ins_msg AS (
                  ${(params.edit===0)?
                      `INSERT INTO chat_msgs(chat_groups_id, autor_id, insdate, txt, stage,type${(params.hasOwnProperty('parentId'))?',parent_id,parent_type':''}) 
                       Select gm.chat_groups_id,
                              gm.user_id,
                              CURRENT_TIMESTAMP,
                              $1,
                              1,
                              $3
                              ${(params.hasOwnProperty('parentId'))?//просто так не верим, проверяем что переданный родительский айди принадлежит этой группе и не является системным
                              `,(Select id
                                   from chat_msgs cm
                                  where cm.chat_groups_id=$2
                                    and id=$${paramsDB.length-1}
                                    and cm.type<8
                                )
                               ,$${paramsDB.length}`
                              :''
                              }
                         from group_info gm
                         ${(hasUpload)?'cross join claimed':''}
                      RETURNING id${(typeMedia.hasOwnProperty(params['type']))?',txt':''}`
                  :
                      (params.hasOwnProperty('isDel'))?
                      `Update chat_msgs
                          set stage=2,
                              upddate=CURRENT_TIMESTAMP
                        where chat_groups_id=$1
                          and id=$2
                          and stage=1
                          and type<8
                          and exists(Select 1
                                      from chat_groups_members gm
                                      join chat_groups g
                                        on g.id=gm.chat_groups_id
                                       and g.status=1/*только в активные группы можно слать сообщения*/
                                      left join chat_groups_admin ga
                                        on ga.chat_groups_id=g.id
                                       and ga.user_id=${userObj.id}/*проверка принадлежности к админам*/
                                       and ga.status=1                          
                                      where gm.user_id=${userObj.id}
                                        and gm.chat_groups_id=$1
                                        and (g.type=1 or gm.status in (1,6))
                                        and (g.type=1 or chat_msgs.autor_id=${userObj.id} or ga.id is not null)/*можно удалять для групп/каналлов только авторам и админам*/
                                    )
                        RETURNING upddate`
                      :
                      `Update chat_msgs
                          set txt=$1,
                              upddate=CURRENT_TIMESTAMP
                        where chat_groups_id=$2
                          and id=$3
                          and stage=1
                          and exists(Select 1
                                      from chat_groups_members gm 
                                      join chat_groups g
                                        on g.id=gm.chat_groups_id
                                       and g.status=1/*только в активные группы можно слать сообщения*/
                                      left join chat_groups_admin ga
                                        on ga.chat_groups_id=g.id
                                       and ga.user_id=${userObj.id}
                                       and ga.status=1                        
                                      where gm.user_id=${userObj.id}
                                        and gm.chat_groups_id=$2
                                        and (g.type=1 or (gm.status in (1,6) and g.type=2) or (g.type=3 and ga.id is not null))                                        
                                    )
                          and autor_id=${userObj.id}/*можно изменять только авторам*/
                          and (EXTRACT(EPOCH FROM (CURRENT_TIMESTAMP - insdate)) / 3600)<1
                          and type in (1,6,7)/*видео/аудио не изменяются (txt - ключ файла)*/
                        RETURNING upddate,id,txt`
                  }    
                  ),
                  usersBroadcastAll as (
                    Select gm.user_id,gm.chat_groups_id${(typeMedia.hasOwnProperty(params['type']))?`,'' txt`:''}
                      from chat_groups_members gm
                      join chat_groups g
                        on g.id=gm.chat_groups_id                      
                    where gm.user_id!=${userObj.id}
                      and (g.type=1 or gm.status in (1,6))
                      and ${((params['type']===12) && (isSystem===true))?'false':'true'} /*сообщение только для админов, не будем здесь усложнять алгоритм, находим их в groupMemberAdd*/
                      and gm.chat_groups_id=$${(params.hasOwnProperty('isDel'))?1:2}
                      AND EXISTS (SELECT 1 FROM ins_msg)
                  ),
                  ${(!params.hasOwnProperty('isDel'))?
                  `ins_states AS (
                    INSERT INTO chat_msgs_state (msg_id, user_id, state)
                    SELECT i.id, gm.user_id, 1
                      FROM ins_msg i
                      CROSS JOIN LATERAL (
                        SELECT u.user_id 
                          FROM usersBroadcastAll u
                      ) gm
                    ON CONFLICT ON CONSTRAINT chat_msgs_state_pkey
                    DO UPDATE SET 
                        state  = 1   
                  ),`
                  :`del_cms as (
                    Delete from chat_msgs_state
                     Where msg_id=$2
                       and EXISTS (SELECT 1 FROM ins_msg)
                  ),`
                  }
                  usersBroadcast as (
                    ${getSqlUserBroadcast('usersBroadcastAll')}  
                  )                                  
                  Select jsonb_build_object(
                            'msgId', ${(params.edit===0)?`(Select id From ins_msg m)`:params.edit},
                             ${(((params.edit===0) && (typeMedia.hasOwnProperty(params['type']))) || (isEditTxt))?
                               //при изменении - сохранённый текст: l1 рассылает его, а не присланный клиентом
                               `'txt', (Select txt From ins_msg m),`
                               :''
                             }
                            'groupType',(Select chat_groups_type from group_info),
                            'groupName',(Select chat_groups_name from group_info),
                            'users', (Select jsonb_agg(gm) From usersBroadcast gm)
                         ) as val
                   Where EXISTS (SELECT 1 FROM ins_msg)`     
          };          
          var resDB = await query.find0(context);
          if (resDB.length>0) {
            result=resDB[0].val;
          }            
        }
      } catch (err) {
        console.log('err chat.setMsgTxt',err);
      }
    }
    return result;
}
