'use strict';

module.exports=(tabAdd)=>{  
  return `Select *
            From (/*информируем только активных пользователей*/
                  Select 1 rn,
                          rua.id, 
                          rua.user_id, 
                          --rua.vis_contacts, 
                          rus.subscription, 
                          --rua.group_id, 
                          rua.key_socket,
                          --rua.last_menu,
                          r.hash user_hash
                    from ${tabAdd} gm
                    Join rep_users_auth rua
                      on rua.user_id = gm.user_id
                      AND rua.state = true AND rua.expires_at>CURRENT_TIMESTAMP
                    left join chat_groups_user_settings  s
                      on s.user_id=gm.user_id
                      and s.chat_groups_id=gm.chat_groups_id
                    Left join rep_users_pwa_subscriptions rus
                      on rus.endpoint=rua.pwa_endpoint
                      and rus.user_id=gm.user_id
                      and Coalesce(s.pwa_push,true)=true/*либо не сущесвует настройки для группы либо установлено разрешение явно на отправку сообщений*/
                    Join rep_users r
                      on r.user_id=gm.user_id AND r.status=4 AND rua.key_socket IS NOT NULL
                    /*пользователи неактивные но у которых есть подписка*/
                    union all
                  Select 2 rn,
                          null id, 
                          rus.user_id, 
                          --false vis_contacts, 
                          rus.subscription, 
                          --null group_id, 
                          null key_socket,
                          --null last_menu,
                          r.hash user_hash
                    from ${tabAdd} gm
                    join rep_users_pwa_subscriptions rus
                      on rus.user_id=gm.user_id
                    join rep_users r
                      on r.user_id=rus.user_id AND r.status=4
                    left join rep_users_auth rua
                      on rua.user_id = gm.user_id
                      AND rua.state = true AND rua.key_socket IS NOT NULL AND rua.expires_at>CURRENT_TIMESTAMP
                    left join chat_groups_user_settings  s
                      on s.user_id=gm.user_id
                      and s.chat_groups_id=gm.chat_groups_id
                    Where rua.id is null
                      /* Подписка может пережить сессию. Проверяем именно её endpoint. */
                      and exists (
                        select 1 from rep_users_auth a
                         where a.user_id=rus.user_id and a.pwa_endpoint=rus.endpoint
                           and a.key_socket is not null and a.expires_at>CURRENT_TIMESTAMP
                      )
                      and Coalesce(s.pwa_push,true)=true /*либо не сущесвует настройки для группы либо установлено разрешение явно на отправку сообщений*/
                    Group By rus.user_id,
                            r.hash,
                            rus.subscription
                  ) t
              Order by user_id,rn`;  
}
