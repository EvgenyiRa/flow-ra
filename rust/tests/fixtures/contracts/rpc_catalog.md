# Каталог RPC-методов L2 и действий `webRtc` L1 (Задача 0.6)

Машиночитаемая версия: [rpc_catalog.json](rpc_catalog.json). Сформировано из исходного кода эталона Node.js (`cea442c1`).

## Сводка
- Всего экспортируемых методов L2: **101** (`auth`: 19, `chat`: 62, `forms.admin.users`: 18, `forms.settings`: 2).
- Классы доступа: `Browser` — **58**, `Denied` — **33**, `B1` — **10**.
- В `authRes.methods` браузер получает **59** имён (58 `Browser` L2 + локальный `webRtc`).
- Устаревшая запись в `browserDeniedMethods` без файла экспорта: `auth.setClient`.
- Внутренние экспорты без подтверждённого вызова из активного L1: `auth.getCaptcha`, `auth.offUsers`, `auth.remPwd`, `auth.updRedisKeyTTL` (не открывать новых входов в Rust).
- Локальный `webRtc`: **38** действий (плюс 8 подкоманд `roomAction`).

## Методы L2 (101)

| Метод | Класс | Арность | Параметры | Точки входа | Таблицы PG | Эффекты / Флаги |
|---|---|---|---|---|---|---|
| `auth.del` | `Browser` | 1 | `keyAuth` | ws:method; ws:methodUnidirectional; l1:direct (backend_l1/services/webSocket.js) | — | — |
| `auth.getCaptcha` | `Denied` | 2 | `ip, keyOldCaptcha` | internal_export_unused | — | UNUSED_IN_L1 |
| `auth.getSessions` | `Browser` | 1 | `authKey` | ws:method; ws:methodUnidirectional | rep_users_auth | — |
| `auth.offAuthUsers` | `Denied` | 1 | `keyR` | l1:gateway_only (backend_l1/services/webSocket.js) | rep_users_auth | — |
| `auth.offUsers` | `Denied` | 1 | `keyR` | internal_export_unused | rep_users_auth | UNUSED_IN_L1 |
| `auth.remPwd` | `Denied` | 4 | `emailIn, captchaKey, captchaTxt, ip` | internal_export_unused | rep_users | smtp, UNUSED_IN_L1 |
| `auth.restoreB1` | `B1` | 9 | `keyAuth, challengePayload, signature, visContacts, pwaEndpoint, langIn, ip, userAgent, b1Key` | l1:internal_b1 (b1Key) | — | b1Key |
| `auth.revokeOtherSessions` | `Browser` | 1 | `authKey` | ws:method; ws:methodUnidirectional | — | — |
| `auth.revokeSession` | `Browser` | 2 | `sessionId, authKey` | ws:method; ws:methodUnidirectional | rep_users_auth | — |
| `auth.saveUserAttr` | `Browser` | 4 | `key, val, authKey, ...others` | ws:method; ws:methodUnidirectional | rep_users, rep_users_logs | smtp, ldap |
| `auth.set` | `Denied` | 9 | `login, pwd, visContacts, pwaEndpoint, langIn, ip, keySocket, pubKey, userAgent` | l1:gateway_only (backend_l1/services/webSocket.js) | rep_users_auth | ldap |
| `auth.set2faB1` | `B1` | 10 | `token, code, visContacts, pwaEndpoint, langIn, ip, keySocket, pubKey, userAgent, b1Key` | l1:internal_b1 (b1Key) | — | b1Key |
| `auth.setLang` | `Browser` | 2 | `langIn, authKey` | ws:method; ws:methodUnidirectional | rep_users_auth | — |
| `auth.setLastMenu` | `Browser` | 2 | `hash, keyAuth` | ws:method; ws:methodUnidirectional | rep_users | — |
| `auth.stateChangeB1` | `B1` | 3 | `newVal, authId, b1Key` | l1:internal_b1 (b1Key) | rep_users_auth | b1Key |
| `auth.touchSessionsB1` | `B1` | 2 | `authIds, b1Key` | l1:internal_b1 (b1Key) | rep_users_auth | b1Key |
| `auth.updPwd` | `Browser` | 3 | `pwdOld, pwdNew, keyAuth` | ws:method; ws:methodUnidirectional | rep_users, rep_users_logs | smtp, ldap |
| `auth.updRedisKeyTTL` | `Denied` | 1 | `keyAuth` | internal_export_unused | — | UNUSED_IN_L1 |
| `auth.userChangeEmail` | `Browser` | 2 | `params, authKey` | ws:method; ws:methodUnidirectional | rep_users, rep_users_auth, rep_users_logs | smtp, ldap |
| `chat.checkAccessPhoto` | `Denied` | 2 | `photoId, authKey` | l1:gateway_only (backend_l1/controllers/filesGetPhotoUser.js) | chat_groups, chat_groups_members, rep_users_photo | — |
| `chat.checkMember` | `Denied` | 2 | `groupId, authKey` | l1:gateway_only (backend_l1/controllers/filesSet.js) | chat_groups, chat_groups_admin, chat_groups_members | — |
| `chat.contactAdd` | `Denied` | 2 | `params, authKey` | l1:gateway_only (backend_l1/services/webSocket.js) | chat_groups, chat_groups_members, chat_logs, chat_users_block, rep_settings, rep_users, rep_users_settings | chat_logs |
| `chat.contactAgreement` | `Denied` | 2 | `params, authKey` | l1:gateway_only (backend_l1/services/webSocket.js) | chat_groups, chat_groups_members, chat_logs, chat_users_block | chat_logs |
| `chat.contactDel` | `Denied` | 2 | `params, authKey` | l1:gateway_only (backend_l1/services/webSocket.js) | chat_groups, chat_groups_admin, chat_groups_members, chat_logs | chat_logs |
| `chat.delMsgs` | `Denied` | 3 | `params, authKey, ...others` | l1:gateway_only (backend_l1/services/webSocket.js) | chat_groups, chat_groups_admin, chat_groups_members, chat_msgs, chat_msgs_state | — |
| `chat.delMsgsStateUser` | `Browser` | 3 | `groupId, msgIds, authKey` | ws:method; ws:methodUnidirectional | chat_msgs, chat_msgs_state | — |
| `chat.delMsgsStateUserB1` | `B1` | 5 | `groupId, msgId, userHash, msgIds, ...others` | http:/auth/delmsgstateuser (rep_users.hash) | chat_msgs, chat_msgs_state, rep_users | — |
| `chat.delPhotoGroup` | `Browser` | 2 | `photoId, authKey` | ws:method; ws:methodUnidirectional; l1:direct (backend_l1/services/uploadPhoto.js) | chat_groups, chat_groups_photo | files |
| `chat.delPhotoUser` | `Browser` | 2 | `photoId, authKey` | ws:method; ws:methodUnidirectional; l1:direct (backend_l1/services/uploadPhoto.js) | rep_users_photo | files |
| `chat.delPwaSubscriptionB1` | `B1` | 2 | `endpoint, b1Key` | l1:internal_b1 (b1Key) | rep_users_pwa_subscriptions | b1Key |
| `chat.delPwaSubscriptionUser` | `Browser` | 2 | `endpoint, authKey` | ws:method; ws:methodUnidirectional | rep_users_pwa_subscriptions | — |
| `chat.forwardMsgs` | `Denied` | 3 | `params, authKey, ...others` | l1:gateway_only (backend_l1/services/webSocket.js) | chat_groups, chat_groups_admin, chat_groups_members, chat_msgs, chat_msgs_state, rep_users | — |
| `chat.getBlockUsers` | `Browser` | 1 | `authKey` | ws:method; ws:methodUnidirectional | chat_users_block, rep_users, rep_users_photo | — |
| `chat.getCallBansB1` | `B1` | 2 | `params, b1Key` | l1:internal_b1 (b1Key) | chat_call_bans, chat_groups | b1Key |
| `chat.getContactIdsB1` | `B1` | 2 | `userId, b1Key` | l1:internal_b1 (b1Key) | chat_groups, chat_groups_members, rep_users | b1Key |
| `chat.getContacts` | `Browser` | 2 | `params, authKey` | ws:method; ws:methodUnidirectional | chat_groups, chat_groups_admin, chat_groups_members, chat_groups_photo, chat_groups_user_settings, chat_msgs, chat_msgs_state, rep_users, rep_users_auth, rep_users_photo | — |
| `chat.getFirstNoReadMsg` | `Browser` | 3 | `groupId, lastId, authKey` | ws:method; ws:methodUnidirectional | chat_groups, chat_groups_admin, chat_groups_members, chat_msgs, chat_msgs_state | — |
| `chat.getGroupAdmins` | `Browser` | 5 | `params, page, sizePerPage, filterObj, authKey` | ws:method; ws:methodUnidirectional | chat_groups, chat_groups_admin, chat_groups_members, rep_users, rep_users_photo | — |
| `chat.getGroupAdminsContacts` | `Browser` | 2 | `groupId, authKey` | ws:method; ws:methodUnidirectional | chat_groups, chat_groups_admin, chat_groups_block, chat_groups_members, chat_users_block, rep_users | — |
| `chat.getGroupDesc` | `Browser` | 2 | `groupId, authKey` | ws:method; ws:methodUnidirectional | chat_groups, chat_groups_members | — |
| `chat.getGroupExists` | `Denied` | 3 | `groupId, authKey, photoId` | l1:gateway_only (backend_l1/controllers/filesGetPhotoGroup.js) | chat_groups, chat_groups_members, chat_groups_photo | — |
| `chat.getGroupIdBySysname` | `Browser` | 2 | `sysname, authKey` | ws:method; ws:methodUnidirectional | chat_groups | — |
| `chat.getGroupMembers` | `Browser` | 5 | `params, page, sizePerPage, filterObj, authKey` | ws:method; ws:methodUnidirectional | chat_groups, chat_groups_admin, chat_groups_members, rep_users, rep_users_photo | — |
| `chat.getGroupMembersByMsgs` | `Browser` | 3 | `groupId, msgs, authKey` | ws:method; ws:methodUnidirectional | chat_groups, chat_groups_admin, chat_groups_members, chat_msgs, rep_users, rep_users_photo | — |
| `chat.getGroupMembersCall` | `Denied` | 2 | `groupId, authKey` | l1:gateway_only (backend_l1/services/webSocket.js) | chat_groups, chat_groups_members, rep_users | — |
| `chat.getGroupMembersContacts` | `Browser` | 2 | `groupId, authKey` | ws:method; ws:methodUnidirectional | chat_groups, chat_groups_admin, chat_groups_block, chat_groups_members, chat_users_block, rep_settings, rep_users, rep_users_settings | — |
| `chat.getGroupPrivateHash` | `Browser` | 1 | `authKey` | ws:method; ws:methodUnidirectional | — | — |
| `chat.getMsgForMedia` | `Denied` | 2 | `idMsg, authKey` | l1:gateway_only (backend_l1/controllers/filesGet.js) | chat_groups, chat_groups_members, chat_msgs | — |
| `chat.getMsgs` | `Browser` | 2 | `params, authKey` | ws:method; ws:methodUnidirectional | chat_groups, chat_groups_admin, chat_groups_members, chat_msgs, chat_msgs_state, rep_users | — |
| `chat.getRoomByKey` | `Denied` | 2 | `roomKey, authKey` | l1:gateway_only (backend_l1/services/webSocket.js) | rep_users | — |
| `chat.getRoomKey` | `Browser` | 1 | `authKey` | ws:method; ws:methodUnidirectional; l1:direct (backend_l1/services/webSocket.js) | rep_users | — |
| `chat.getUsersInfo` | `Browser` | 2 | `params, authKey` | ws:method; ws:methodUnidirectional | chat_groups, chat_groups_members, rep_users | — |
| `chat.getUsersInvitation` | `Browser` | 1 | `authKey` | ws:method; ws:methodUnidirectional | chat_groups, chat_groups_members, rep_users, rep_users_photo | — |
| `chat.groupAdminAdd` | `Denied` | 2 | `params, authKey` | l1:gateway_only (backend_l1/services/webSocket.js) | chat_groups, chat_groups_admin, chat_groups_block, chat_groups_members, chat_groups_photo, chat_logs, chat_users_block, rep_users | chat_logs |
| `chat.groupAdminAgreement` | `Denied` | 2 | `params, authKey` | l1:gateway_only (backend_l1/services/webSocket.js) | chat_groups, chat_groups_admin, chat_groups_block, chat_groups_members, chat_logs, chat_users_block | chat_logs |
| `chat.groupAdminDel` | `Denied` | 2 | `params, authKey` | l1:gateway_only (backend_l1/services/webSocket.js) | chat_groups, chat_groups_admin, chat_groups_members, chat_logs, chat_msgs, rep_users | chat_logs |
| `chat.groupMemberAdd` | `Denied` | 2 | `params, authKey` | l1:gateway_only (backend_l1/services/webSocket.js) | chat_groups, chat_groups_admin, chat_groups_block, chat_groups_members, chat_groups_photo, chat_logs, chat_users_block, rep_settings, rep_users, rep_users_settings | chat_logs |
| `chat.groupMemberAdminAgreement` | `Denied` | 2 | `params, authKey` | l1:gateway_only (backend_l1/services/webSocket.js) | chat_groups, chat_groups_admin, chat_groups_members, chat_logs, chat_msgs, rep_users, rep_users_photo | chat_logs |
| `chat.groupMemberAgreement` | `Denied` | 2 | `params, authKey` | l1:gateway_only (backend_l1/services/webSocket.js) | chat_groups, chat_groups_block, chat_groups_members, chat_logs, chat_users_block | chat_logs |
| `chat.groupMemberDel` | `Denied` | 2 | `params, authKey` | l1:gateway_only (backend_l1/services/webSocket.js) | chat_groups, chat_groups_admin, chat_groups_members, chat_logs, chat_msgs, rep_users | chat_logs |
| `chat.registerUpload` | `Denied` | 3 | `groupId, files, authKey` | l1:gateway_only (backend_l1/controllers/filesSet.js) | chat_pending_uploads | — |
| `chat.roomBanSetB1` | `B1` | 4 | `ownerId, userId, creatorId, b1Key` | l1:internal_b1 (b1Key) | chat_room_bans | b1Key |
| `chat.roomBansGetB1` | `B1` | 2 | `ownerId, b1Key` | l1:internal_b1 (b1Key) | chat_room_bans | b1Key |
| `chat.searchContacts` | `Browser` | 5 | `login, fio, email, usersExist, authKey` | ws:method; ws:methodUnidirectional | chat_groups, chat_groups_members, chat_users_block, rep_settings, rep_users, rep_users_photo, rep_users_settings | smtp |
| `chat.searchContactsGroup` | `Browser` | 6 | `groupId, login, fio, email, usersExist, authKey` | ws:method; ws:methodUnidirectional | chat_groups, chat_groups_admin, chat_groups_block, chat_groups_members, chat_users_block, rep_settings, rep_users, rep_users_photo, rep_users_settings | smtp |
| `chat.searchGroups` | `Browser` | 5 | `groupSysname, groupName, groupsExist, groupType, authKey` | ws:method; ws:methodUnidirectional | chat_groups, chat_groups_members, chat_groups_photo | — |
| `chat.searchMsgs` | `Browser` | 5 | `params, page, sizePerPage, filterObj, authKey` | ws:method; ws:methodUnidirectional | chat_groups, chat_groups_members, chat_msgs, rep_users | — |
| `chat.setCurrGroupId` | `Browser` | 3 | `groupId, lastMenu, authKey` | ws:method; ws:methodUnidirectional | rep_users_auth | — |
| `chat.setGenCurrentPhotoGroup` | `Browser` | 2 | `photoId, authKey` | ws:method; ws:methodUnidirectional | chat_groups, chat_groups_photo | — |
| `chat.setGenCurrentPhotoUser` | `Browser` | 2 | `photoId, authKey` | ws:method; ws:methodUnidirectional | rep_users_photo | — |
| `chat.setGroup` | `Browser` | 2 | `params, authKey` | ws:method; ws:methodUnidirectional | chat_groups, chat_groups_admin, chat_groups_members, chat_groups_reserved_names, chat_logs | chat_logs |
| `chat.setGroupUserSetting` | `Browser` | 4 | `groupId, key, val, authKey` | ws:method; ws:methodUnidirectional | chat_groups_members, chat_groups_user_settings | — |
| `chat.setMsgReact` | `Denied` | 2 | `params, authKey` | l1:gateway_only (backend_l1/services/webSocket.js) | chat_groups, chat_groups_members, chat_msgs, rep_users_auth | — |
| `chat.setMsgsStateUser` | `Browser` | 3 | `groupId, msgIds, authKey` | ws:method; ws:methodUnidirectional | chat_msgs, chat_msgs_state | — |
| `chat.setMsgTxt` | `Denied` | 4 | `params, authKey, isSystem, ...others` | l1:gateway_only (backend_l1/services/webSocket.js) | chat_groups, chat_groups_admin, chat_groups_members, chat_msgs, chat_msgs_state, chat_pending_uploads | — |
| `chat.setPhotoGroup` | `Denied` | 2 | `groupId, authKey` | l1:gateway_only (backend_l1/services/uploadPhoto.js) | chat_groups, chat_groups_photo | — |
| `chat.setPhotoUser` | `Denied` | 1 | `authKey` | l1:gateway_only (backend_l1/services/uploadPhoto.js) | rep_users_photo | — |
| `chat.setPwaSubscriptionUser` | `Browser` | 2 | `subscriptionsIn, authKey` | ws:method; ws:methodUnidirectional | rep_users_auth, rep_users_pwa_subscriptions | — |
| `chat.setVisContacts` | `Browser` | 4 | `val, groupId, lastMenu, authKey` | ws:method; ws:methodUnidirectional | rep_users_auth | — |
| `chat.unBlockUser` | `Browser` | 2 | `userId, authKey` | ws:method; ws:methodUnidirectional | chat_logs, chat_users_block | chat_logs |
| `chat.updRoomKey` | `Browser` | 1 | `authKey` | ws:method; ws:methodUnidirectional | rep_users | — |
| `forms.admin.users.activationCodeConfirm` | `Denied` | 2 | `params, authKey` | http:/auth/gen (public, ip) | rep_users, rep_users_logs | smtp, ldap |
| `forms.admin.users.callBansClear` | `Denied` | 1 | `authKey` | l1:gateway_only (backend_l1/services/webSocket.js) | chat_call_bans, chat_logs | Admin, chat_logs |
| `forms.admin.users.callBanSet` | `Denied` | 2 | `params, authKey` | l1:gateway_only (backend_l1/services/webSocket.js) | chat_call_bans, chat_groups, chat_logs, rep_users | Admin, chat_logs |
| `forms.admin.users.callBansGet` | `Browser` | 1 | `authKey` | ws:method; ws:methodUnidirectional | chat_call_bans, chat_groups, rep_users | Admin |
| `forms.admin.users.delRight` | `Browser` | 2 | `right_id, authKey` | ws:method; ws:methodUnidirectional | rep_rights, rep_users_logs, rep_users_rights | Admin, TX |
| `forms.admin.users.delUser` | `Browser` | 2 | `user_id, authKey` | ws:method; ws:methodUnidirectional | rep_users, rep_users_logs, rep_users_rights | Admin, TX |
| `forms.admin.users.exportMsgs` | `Browser` | 2 | `params, authKey` | ws:method; ws:methodUnidirectional | chat_groups, chat_logs, chat_msgs, rep_users | Admin, chat_logs, export_stream |
| `forms.admin.users.findChats` | `Browser` | 2 | `text, authKey` | ws:method; ws:methodUnidirectional | chat_groups | Admin |
| `forms.admin.users.getCountEmail` | `Browser` | 4 | `type, email, user_id, authKey` | ws:method; ws:methodUnidirectional | rep_users | Admin |
| `forms.admin.users.getCountLogin` | `Browser` | 4 | `type, login, user_id, authKey` | ws:method; ws:methodUnidirectional | rep_users | Admin |
| `forms.admin.users.getCountRight` | `Browser` | 4 | `type, sysname, right_id, authKey` | ws:method; ws:methodUnidirectional | rep_rights | Admin |
| `forms.admin.users.getTableOLAP` | `Browser` | 2 | `dataIn, keyAuth` | ws:method; ws:methodUnidirectional | rep_rights, rep_users, rep_users_rights | Admin, olap_temp_tables |
| `forms.admin.users.regenAuthCode` | `Denied` | 2 | `params, authKey` | http:/auth/gen (public, ip) | rep_users, rep_users_email | smtp, ldap |
| `forms.admin.users.selectRights` | `Browser` | 2 | `params, authKey` | ws:method; ws:methodUnidirectional | rep_rights | Admin |
| `forms.admin.users.selectUsers` | `Browser` | 2 | `params, authKey` | ws:method; ws:methodUnidirectional | rep_users | Admin |
| `forms.admin.users.setRight` | `Browser` | 3 | `type, data, authKey` | ws:method; ws:methodUnidirectional | rep_rights, rep_users_logs | Admin, TX |
| `forms.admin.users.setRightChange` | `Browser` | 4 | `checkedIn, userIdIn, rightIdIn, authKey` | ws:method; ws:methodUnidirectional | rep_users_logs, rep_users_rights | Admin |
| `forms.admin.users.setUser` | `Browser` | 3 | `params, authKey, ...others` | http:/auth/gen (public registration, ip); ws:method (Admin) | rep_users, rep_users_email, rep_users_logs | Admin, TX, smtp, ldap |
| `forms.settings.gen` | `Browser` | 1 | `authKey` | ws:method; ws:methodUnidirectional | rep_settings, rep_users_settings | — |
| `forms.settings.set` | `Browser` | 3 | `settingId, val, authKey` | ws:method; ws:methodUnidirectional | rep_settings, rep_users_logs, rep_users_settings | — |

## Действия `webRtc` в L1 (38)

| Действие | Категория | L1 строка | Проверка / роль | Вызовы L2 | События / медиа |
|---|---|---|---|---|---|
| `getRouterRtpCapabilities` | media | L1294 | accepted[uid]===true (звонок) / getCallBans (vc) | chat.getCallBansB1 | media.join, media.webRtc |
| `createWebRtcTransport` | media | L1329 | активный участник комнаты (sid) | — | media.webRtc |
| `connectWebRtcTransport` | media | L1330 | активный участник комнаты (sid) | — | media.webRtc |
| `createSendTransport` | media | L1331 | активный участник комнаты (sid) | — | media.webRtc |
| `connectSendTransport` | media | L1332 | активный участник комнаты (sid) | — | media.webRtc |
| `producerClosed` | media | L1333 | владелец producer (sid) | — | media.webRtc, webRtcProduceDel |
| `consume` | media | L1334 | участник той же комнаты (rid) | — | media.webRtc |
| `consumeNew` | media | L1335 | участник той же комнаты (rid) | — | media.webRtc |
| `resume` | media | L1336 | владелец consumer (sid) | — | media.webRtc |
| `produce` | media | L1338 | 1 producer на kind, проверка forcedOff | — | media.webRtc, webRtcProduceNew, webRtcVideoCodec |
| `producerState` | media | L1339 | проверка forcedOff (ограничения организатора) | — | media.webRtc, webRtcProducerState |
| `callStart` | call | L1351 | участник группы, проверка getCallBansB1 | chat.getGroupMembersCall, chat.getRoomKey, chat.getCallBansB1 | videoCallIncoming, videoCallState, videoCallRoom |
| `callAccept` | call | L1463 | приглашённый участник, проверка getCallBansB1 | chat.getCallBansB1 | videoCallState, videoCallRoom, videoCallStop(answeredElsewhere) |
| `callReject` | call | L1502 | приглашённый участник | — | videoCallState, videoCallStop(rejected/rejectedElsewhere) |
| `callInvite` | call | L1524 | принятый участник; не-организатор не приглашает забаненного; организатор одобряет pending | chat.getGroupMembersCall, chat.getCallBansB1, chat.roomBansGetB1 | videoCallIncoming, videoCallState, videoCallRoom, videoCallJoinAnswer |
| `roomJoin` | call | L1645 | проверка getRoomByKey, getCallBansB1, roomBans (forever/call/hour); владелец открывает openRoom, иначе pending 2 мин | chat.getRoomByKey, chat.getCallBansB1, chat.roomBansGetB1 | videoCallRoom, videoCallState, videoCallJoinAnswer, videoCallStop(joinTimeout) |
| `roomAction` | call | L1735 | только организатор комнаты (room.organizerId===uid); 8 команд (accept, reject, organizer, muteAudio, stopVideo, unmuteAudio, resumeVideo, kick) | chat.roomBanSetB1 | media.pauseProducer, media.removeMember, videoCallJoinAnswer, videoCallRoom, videoCallControl, videoCallState, videoCallStop(kicked/joinRejected) |
| `callChatSend` | call | L1812 | только принятый участник (accepted[uid]===true), лимит 500 сообщений в RAM | — | videoCallChat |
| `callChatEdit` | call | L1813 | только автор сообщения в принятом составе | — | videoCallChat |
| `callChatHistory` | call | L1814 | только принятый участник (до 500 сообщений из RAM) | — | — |
| `callBanSet` | admin_call | L1856 | Admin (проверяет L2); немедленно завершает/исключает активные звонки | forms.admin.users.callBanSet | media.removeMember, media.roomClose, videoCallStop(callsDisabled) |
| `callBansClear` | admin_call | L1871 | Admin (проверяет L2) | forms.admin.users.callBansClear | — |
| `callEnd` | call | L1883 | принятый участник / организатор | — | media.leave, media.roomClose, videoCallState, videoCallRoom, videoCallStop(ended) |
| `leave` | call | L1888 | участник звонка или общего видеочата | — | media.leave, videoCallState, videoCallRoom, videoCallStop |
| `chatSendMsgTxt` | chat | L1291 | авторизованный пользователь; при isDel делегирует в chat.delMsgs без push | chat.setMsgTxt, chat.delMsgs | chatBroadcastMsg, chatBroadcastMsgSync, chatBroadcastMsgsDel |
| `chatDelMsgs` | chat | L1992 | авторизованный пользователь, пакет ≤100 ID, без push | chat.delMsgs | chatBroadcastMsgsDel |
| `chatForwardMsgs` | chat | L2019 | авторизованный пользователь, пакет ≤100 ID, комментарий первым, 1 push на пересылку | chat.forwardMsgs | chatBroadcastMsg, chatBroadcastMsgSync |
| `chatSendMsgReact` | chat | L2093 | авторизованный пользователь, рассылка без push | chat.setMsgReact | chatBroadcastMsgReact |
| `chatContactAdd` | chat | L2117 | авторизованный пользователь | chat.contactAdd | chatBroadcastContactAgreement |
| `chatGroupMembersAdd` | chat | L2176 | админ/создатель группы (проверяет L2) | chat.groupMemberAdd | chatBroadcastGroupMemberAgreement, chatBroadcastMsg, chatBroadcastMsgSync |
| `chatGroupAdminsAdd` | chat | L2346 | создатель/админ (проверяет L2) | chat.groupAdminAdd | chatBroadcastGroupAdminAgreement |
| `chatContactAgreement` | chat | L2405 | получатель заявки (проверяет L2) | chat.contactAgreement | chatBroadcastContactAgreementCallback |
| `chatGroupMemberAgreement` | chat | L2465 | приглашённый/заявитель (проверяет L2) | chat.groupMemberAgreement | chatBroadcastGroupMemberAgreementCallback, chatBroadcastMsg, chatBroadcastMsgSync |
| `chatGroupMemberAdminAgreement` | chat | L2545 | админ группы (проверяет L2) | chat.groupMemberAdminAgreement | chatBroadcastGroupMemberAdminAgreementCallback |
| `chatGroupAdminAgreement` | chat | L2689 | приглашённый в админы (проверяет L2) | chat.groupAdminAgreement | chatBroadcastGroupRole, chatBroadcastMsg, chatBroadcastMsgSync |
| `chatContactDel` | chat | L2823 | участник контакта/создатель выхода из группы (проверяет L2) | chat.contactDel | chatBroadcastContactDel |
| `chatGroupMembersDel` | chat | L2885 | админ/создатель или самостоятельный выход (проверяет L2) | chat.groupMemberDel | chatBroadcastGroupRole, chatBroadcastMsg, chatBroadcastMsgSync |
| `chatGroupAdminsDel` | chat | L3032 | создатель группы (проверяет L2) | chat.groupAdminDel | chatBroadcastGroupRole, chatBroadcastMsg, chatBroadcastMsgSync |
