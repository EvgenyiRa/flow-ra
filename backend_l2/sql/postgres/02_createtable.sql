/*Необходимо предварительно выдать права на работу с таблицами 
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO ap_user;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ap_user; 
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL PRIVILEGES ON TABLES TO ap_user;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE ON SEQUENCES TO ap_user;
GRANT USAGE ON SCHEMA public TO ap_user;
GRANT CREATE ON SCHEMA public TO ap_user;
DO $$ 
DECLARE 
   table_name text;
BEGIN 
   FOR table_name IN (SELECT tablename FROM pg_tables WHERE schemaname = 'public')
   LOOP
      EXECUTE 'GRANT ALL PRIVILEGES ON TABLE ' || table_name || ' TO ap_user';
   END LOOP;
END $$;
DO $$
DECLARE
    r RECORD;
BEGIN
    FOR r IN SELECT schemaname, matviewname FROM pg_matviews WHERE schemaname = 'public' LOOP
        EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I.%I TO ap_user;', r.schemaname, r.matviewname);
    END LOOP;
END $$;*/
DO $$
 DECLARE user_id_v numeric(19);
 BEGIN
    EXECUTE 'CREATE SEQUENCE rep_users_id_sq';
    EXECUTE 'CREATE SEQUENCE rep_rights_id_sq START 1005';
    EXECUTE 'CREATE SEQUENCE rep_users_rights_id_sq';
	EXECUTE 'CREATE SEQUENCE chat_groups_id_sq';
	EXECUTE 'CREATE SEQUENCE chat_msgs_id_sq';
	EXECUTE 'Create sequence if not exists rep_users_auth_sq';
	EXECUTE 'CREATE SEQUENCE rep_users_photo_id_sq';
	EXECUTE 'CREATE SEQUENCE chat_groups_photo_id_sq';
	EXECUTE 'CREATE SEQUENCE chat_groups_admin_id_sq';

	--ключ личной комнаты аудио/видео звонков: 16 случайных байт (uuid v4, 122 бита случайности)
	--в base64url без "=" - 22 символа, безопасен для ссылок и компактен для QR-кода; расширения не нужны (PostgreSQL 13+)
	EXECUTE 'CREATE OR REPLACE FUNCTION gen_room_key() RETURNS varchar(22)
		LANGUAGE sql VOLATILE
		AS $f$ SELECT rtrim(translate(encode(uuid_send(gen_random_uuid()), ''base64''), ''+/'', ''-_''), ''='')::varchar(22) $f$';

	--нормализация имени группы/канала для сравнения со списком зарезервированных:
	--регистр (кириллица - явно, не зависит от локали БД), ё=е, без пробелов, "_" и "-"
	EXECUTE 'CREATE OR REPLACE FUNCTION chat_name_norm(v text) RETURNS text
		LANGUAGE sql IMMUTABLE PARALLEL SAFE
		AS $f$ SELECT regexp_replace(translate(lower(v), ''АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯё'', ''абвгдеежзийклмнопрстуфхцчшщъыьэюяе''), ''[[:space:]_-]+'', '''', ''g'') $f$';

    EXECUTE 'CREATE TABLE IF NOT EXISTS rep_users
		(
			user_id numeric(17,0) NOT NULL DEFAULT nextval(''rep_users_id_sq''),
			fio character varying(120) NOT NULL,
			login character varying(100) NOT NULL,
			password character varying(200) NOT NULL,
			email character varying(254),
			phone character varying(100),
			status numeric(2,0),
			sex numeric(1,0),
			birthday date,
			last_menu character varying(50),
			hash varchar(128) NOT NULL,
			rights_version bigint NOT NULL DEFAULT 0,
			room_key varchar(22) NOT NULL DEFAULT gen_room_key(),
			CONSTRAINT rep_users_hash_unique UNIQUE (hash),
			CONSTRAINT rep_users_room_key_unique UNIQUE (room_key),
			CONSTRAINT rep_users_pkey PRIMARY KEY (user_id)
		)';
	EXECUTE 'COMMENT ON COLUMN rep_users.room_key IS ''Ключ (идентификатор) личной комнаты аудио/видео звонков пользователя, заполняется автоматически''';
	EXECUTE 'COMMENT ON TABLE rep_users IS ''Пользователи''';
	EXECUTE 'COMMENT ON COLUMN rep_users.user_id IS ''Идентификатор пользователя''';
	EXECUTE 'COMMENT ON COLUMN rep_users.fio IS ''ФИО (отображаемое имя пользователя)''';
	EXECUTE 'COMMENT ON COLUMN rep_users.login IS ''Логин для входа (при входе через LDAP/AD - логин домена)''';
	EXECUTE 'COMMENT ON COLUMN rep_users.password IS ''Хэш пароля bcrypt; у пользователей LDAP/AD - хэш случайного пароля (пароль домена не хранится)''';
	EXECUTE 'COMMENT ON COLUMN rep_users.email IS ''Email в нижнем регистре: на него отправляются коды подтверждения''';
	EXECUTE 'COMMENT ON COLUMN rep_users.phone IS ''Номер мобильного телефона (11 цифр, начинается с 8)''';
	EXECUTE 'COMMENT ON COLUMN rep_users.status IS ''1 - ожидает подтверждения email
4 - активен
5 - заблокирован
6 - удалён''';
	EXECUTE 'COMMENT ON COLUMN rep_users.sex IS ''Пол: 1 - мужской, 2 - женский, 3 - другое; -1 или NULL - не установлен''';
	EXECUTE 'COMMENT ON COLUMN rep_users.birthday IS ''Дата рождения''';
	EXECUTE 'COMMENT ON COLUMN rep_users.last_menu IS ''Последний открытый раздел интерфейса (hash маршрута без "#/", например chat/15), по нему выбирается меню при входе''';
	EXECUTE 'COMMENT ON COLUMN rep_users.hash IS ''Случайный ключ пользователя (128 hex-символов): авторизация действий из push-уведомлений без сессии (отметка "Прочитано")''';

	EXECUTE 'CREATE INDEX IF NOT EXISTS i_rep_users_login_email
    	ON rep_users USING btree (login, email)';

	EXECUTE 'CREATE INDEX IF NOT EXISTS i_rep_users_lfes_lower
    	ON rep_users USING btree
    	  (lower(login::text),lower(fio::text), lower(email::text), status)';

	EXECUTE 'CREATE UNIQUE INDEX IF NOT EXISTS ui_rep_users_active_login
    	ON rep_users USING btree (lower(login::text)) WHERE (status = 4)';

	EXECUTE 'CREATE UNIQUE INDEX IF NOT EXISTS ui_rep_users_active_email
    	ON rep_users USING btree (lower(email::text)) WHERE ((status = 4) AND (email IS NOT NULL) AND (email <> ''''))';
    

    EXECUTE 'CREATE TABLE IF NOT EXISTS rep_rights
 	(
 		rights_id numeric(5) NOT NULL DEFAULT nextval(''rep_rights_id_sq''),
 		name character varying(500) NOT NULL,
 		sysname character varying(200) NOT NULL UNIQUE,
 		PRIMARY KEY (rights_id)
 	)';
	EXECUTE 'COMMENT ON TABLE rep_rights IS ''Справочник прав доступа''';
	EXECUTE 'COMMENT ON COLUMN rep_rights.rights_id IS ''Идентификатор права (1004 - Admin, добавленные - с 1005)''';
	EXECUTE 'COMMENT ON COLUMN rep_rights.name IS ''Наименование права: ключ перевода frontend/src/messages.js (db.right.*) или текст (права, добавленные администратором)''';
	EXECUTE 'COMMENT ON COLUMN rep_rights.sysname IS ''Системное имя права, по нему право проверяется в коде (например Admin)''';

    CREATE TABLE IF NOT EXISTS rep_session_sync (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      user_id numeric(17) NOT NULL,
      revoked_keys text[] NOT NULL DEFAULT '{}',
      keep_key text,
      rights_version bigint
    );

    EXECUTE 'CREATE TABLE IF NOT EXISTS rep_users_rights
 	(
 		rur_id numeric(17) NOT NULL DEFAULT nextval(''rep_users_rights_id_sq''),
 		user_id numeric(17) NOT NULL,
 		right_id numeric(5) NOT NULL,
 		PRIMARY KEY (rur_id),
 		  UNIQUE(user_id,right_id)
 	)';
	EXECUTE 'COMMENT ON TABLE rep_users_rights IS ''Права, выданные пользователям (читаются при входе)''';
	EXECUTE 'COMMENT ON COLUMN rep_users_rights.rur_id IS ''Идентификатор записи''';
	EXECUTE 'COMMENT ON COLUMN rep_users_rights.user_id IS ''Пользователь (rep_users.user_id)''';
	EXECUTE 'COMMENT ON COLUMN rep_users_rights.right_id IS ''Право (rep_rights.rights_id)''';

	EXECUTE 'CREATE TABLE IF NOT EXISTS rep_settings
		(
			id numeric(3,0) NOT NULL,
			name character varying(250) NOT NULL,
			sysname character varying(50) NOT NULL,
			"group" character varying(250) NOT NULL,
			type numeric(1,0) NOT NULL,
			valide_val jsonb,
			CONSTRAINT rep_settings_pkey PRIMARY KEY (id)
		)';

	EXECUTE 'CREATE UNIQUE INDEX IF NOT EXISTS ui_rep_settings_name
    	ON rep_settings USING btree (name)';

	EXECUTE 'CREATE UNIQUE INDEX IF NOT EXISTS ui_rep_settings_sysname
    	ON rep_settings USING btree (sysname)';
	EXECUTE 'COMMENT ON TABLE rep_settings IS ''Справочник пользовательских настроек (форма "Настройки")''';
	EXECUTE 'COMMENT ON COLUMN rep_settings.id IS ''Идентификатор настройки''';
	EXECUTE 'COMMENT ON COLUMN rep_settings.name IS ''Наименование настройки (подпись в форме): ключ перевода frontend/src/messages.js (db.setting.*)''';
	EXECUTE 'COMMENT ON COLUMN rep_settings.sysname IS ''Системное имя настройки, по нему настройка проверяется в коде (например addGroupsChannels)''';
	EXECUTE 'COMMENT ON COLUMN rep_settings."group" IS ''Раздел формы настроек, в котором выводится настройка: ключ перевода frontend/src/messages.js (db.settingGroup.*)''';
	EXECUTE 'COMMENT ON COLUMN rep_settings."type" IS ''1 - выбор одного значения из списка valide_val.val''';
	EXECUTE 'COMMENT ON COLUMN rep_settings.valide_val IS ''Допустимые значения: {"val":[{"value":число,"label":"ключ перевода db.settingVal.*"}],"def":значение по умолчанию}''';

	EXECUTE 'CREATE TABLE IF NOT EXISTS rep_users_settings
		(
			user_id numeric(17,0) NOT NULL,
			setting_id numeric(3,0) NOT NULL,
			val numeric(4,0) NOT NULL,
			CONSTRAINT rep_users_settings_pkey PRIMARY KEY (user_id, setting_id)
		)';	
	EXECUTE 'COMMENT ON TABLE rep_users_settings IS ''Значения настроек пользователей (нет записи - действует значение по умолчанию rep_settings.valide_val.def)''';
	EXECUTE 'COMMENT ON COLUMN rep_users_settings.user_id IS ''Пользователь (rep_users.user_id)''';
	EXECUTE 'COMMENT ON COLUMN rep_users_settings.setting_id IS ''Настройка (rep_settings.id)''';
	EXECUTE 'COMMENT ON COLUMN rep_users_settings.val IS ''Выбранное значение (value из rep_settings.valide_val.val)''';

	EXECUTE 'CREATE TABLE rep_tab_info
	(
		name character varying(63) NOT NULL,
		create_date timestamp without time zone,
		PRIMARY KEY (name)
	)';
	EXECUTE 'CREATE INDEX IF NOT EXISTS ib_rep_tab_info_cd
    	ON rep_tab_info USING btree (create_date)';		
	EXECUTE 'COMMENT ON TABLE rep_tab_info IS ''Даты создания временных таблиц OLAP_* (PostgreSQL их не хранит): таблицы старше 24 часов удаляются''';
	EXECUTE 'COMMENT ON COLUMN rep_tab_info.name IS ''Имя временной таблицы''';
	EXECUTE 'COMMENT ON COLUMN rep_tab_info.create_date IS ''Дата и время создания таблицы''';

	EXECUTE 'CREATE TABLE IF NOT EXISTS chat_groups
		(
			id numeric(9,0) NOT NULL DEFAULT nextval(''chat_groups_id_sq''::regclass),
			name character varying(150) NOT NULL,
			insdate timestamp with time zone NOT NULL,
			type numeric(2,0) NOT NULL,
			status numeric(1,0) NOT NULL DEFAULT 1,
    		creator_id numeric(17,0) NOT NULL,
			sysname varchar(100) NULL,
			"desc" varchar(300) NULL,
			is_public bool DEFAULT false NULL,
			CONSTRAINT chat_groups_pkey PRIMARY KEY (id)
		)';

	EXECUTE 'CREATE UNIQUE INDEX IF NOT EXISTS ui_chat_groups_name
		ON chat_groups USING btree (name)';

	EXECUTE 'CREATE UNIQUE INDEX IF NOT EXISTS ui_chat_groups_sysname
    	ON chat_groups USING btree (sysname)';	

	EXECUTE 'CREATE INDEX i_chat_groups_its 
		ON chat_groups USING btree (id, status, type)';

	EXECUTE 'COMMENT ON COLUMN chat_groups."type" IS ''1 - два пользователя
		2 - группа
		3 - канал''';
	EXECUTE 'COMMENT ON COLUMN chat_groups.status IS ''1 - активна
		2 - ожидает подтверждения пользователя для 1 типа
		3 - удалена''';	
	EXECUTE 'COMMENT ON TABLE chat_groups IS ''Чаты: переписки двух пользователей (контакты), группы и каналы''';
	EXECUTE 'COMMENT ON COLUMN chat_groups.id IS ''Идентификатор чата''';
	EXECUTE 'COMMENT ON COLUMN chat_groups.name IS ''Название группы/канала; для типа 1 - "<больший user_id>_<меньший user_id>"''';
	EXECUTE 'COMMENT ON COLUMN chat_groups.insdate IS ''Дата и время создания''';
	EXECUTE 'COMMENT ON COLUMN chat_groups.creator_id IS ''Создатель (rep_users.user_id); для типа 1 - пользователь, добавивший контакт''';
	EXECUTE 'COMMENT ON COLUMN chat_groups.sysname IS ''Системное имя публичной группы/канала - часть постоянной ссылки (/g/<sysname> или /c/<sysname>); NULL - приватная группа/канал или тип 1''';
	EXECUTE 'COMMENT ON COLUMN chat_groups."desc" IS ''Описание группы/канала''';
	EXECUTE 'COMMENT ON COLUMN chat_groups.is_public IS ''true - публичная группа/канал (все могут найти, есть sysname), false - приватная''';

	EXECUTE 'CREATE TABLE IF NOT EXISTS chat_groups_members
		(
			chat_groups_id numeric(9,0) NOT NULL,
			user_id numeric(17,0) NOT NULL,
			insdate timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
			status numeric(1) NULL,
			creator_id numeric(17,0),
			CONSTRAINT chat_groups_members_pkey PRIMARY KEY (chat_groups_id, user_id)
		)';
	EXECUTE 'COMMENT ON COLUMN chat_groups_members.status
    	IS ''1 - пользователь/админ подтвердил согласие на вступление
2 - ожидает подтверждения согласия пользователя, когда приглашает админ
3 - ожидает подтверждения админа, когда пользователь добавляет сам себя
4 - удален
5 -  ожидает подтверждения согласия пользователя, когда предлагают стать админом и при этом пользователь еще не член группы
6 -  ожидает подтверждения согласия пользователя, когда предлагают стать админом и при этом пользователь уже член группы
8 - заблокирован (когда пользователь добавляет сам себя, ответ админа)''';
	EXECUTE 'CREATE UNIQUE INDEX IF NOT EXISTS i_chat_groups_members_status
		ON chat_groups_members USING btree
		(chat_groups_id, user_id, status)';
	EXECUTE 'CREATE INDEX IF NOT EXISTS i_chat_groups_members_crtr_id
    	ON chat_groups_members USING btree (creator_id)';
	EXECUTE 'COMMENT ON TABLE chat_groups_members IS ''Участники чатов (для типа 1 - оба пользователя переписки)''';
	EXECUTE 'COMMENT ON COLUMN chat_groups_members.chat_groups_id IS ''Чат (chat_groups.id)''';
	EXECUTE 'COMMENT ON COLUMN chat_groups_members.user_id IS ''Участник (rep_users.user_id)''';
	EXECUTE 'COMMENT ON COLUMN chat_groups_members.insdate IS ''Дата и время добавления''';
	EXECUTE 'COMMENT ON COLUMN chat_groups_members.creator_id IS ''Кто добавил/пригласил участника (rep_users.user_id)''';

	EXECUTE 'CREATE TABLE chat_groups_photo
		(
			id numeric(19,0) NOT NULL DEFAULT nextval(''chat_groups_photo_id_sq''),
			chat_groups_id numeric(9,0) NOT NULL,
			gen numeric(1,0) NULL,
			CONSTRAINT chat_groups_photo_pkey PRIMARY KEY (id)
		)';

	EXECUTE 'CREATE INDEX IF NOT EXISTS i_chat_groups_photo_cid
    	ON chat_groups_photo USING btree (chat_groups_id)';	
	EXECUTE 'COMMENT ON TABLE chat_groups_photo IS ''Фото (аватары) групп/каналов, файлы - на файловом сервере; не более 10 на группу/канал''';
	EXECUTE 'COMMENT ON COLUMN chat_groups_photo.id IS ''Идентификатор фото''';
	EXECUTE 'COMMENT ON COLUMN chat_groups_photo.chat_groups_id IS ''Группа/канал (chat_groups.id)''';
	EXECUTE 'COMMENT ON COLUMN chat_groups_photo.gen IS ''1 - основное (отображаемое) фото, 0 или NULL - остальные''';

	EXECUTE 'CREATE TABLE IF NOT EXISTS chat_msgs
		(
			id numeric(17,0) NOT NULL DEFAULT nextval(''chat_msgs_id_sq''::regclass),
			chat_groups_id numeric(9,0) NOT NULL,
			autor_id numeric(17,0) NOT NULL,
			insdate timestamp with time zone NOT NULL,
			txt character varying(4000) NOT NULL,
			stage numeric(1,0) NOT NULL,
			upddate timestamp with time zone,
			type numeric(2,0) NOT NULL DEFAULT 1,
			reacts jsonb,
			parent_id numeric(17,0),
			parent_type numeric(1,0),
			CONSTRAINT chat_msg_txt_pkey PRIMARY KEY (id)
		)';
	EXECUTE 'COMMENT ON COLUMN chat_msgs.parent_type
    	IS ''Связь с parent_id: 1 - ответ на сообщение, 2 - пересланное (копия) сообщение''';
	EXECUTE 'CREATE INDEX IF NOT EXISTS i_chat_msgs_groups_id
    	ON chat_msgs USING btree (chat_groups_id)';
	EXECUTE 'CREATE INDEX IF NOT EXISTS i_chat_msgs_parent_id
         ON chat_msgs USING btree (parent_id)';
	EXECUTE 'CREATE INDEX IF NOT EXISTS i_chat_msgs_gid_id
         ON chat_msgs USING btree (chat_groups_id, id)';
	EXECUTE 'COMMENT ON COLUMN chat_msgs.type
    	IS ''t:1 - текст,
 v:2 - видео,
 a:3 - аудио,
 o:6 - другое/файлы,
 m:7 - отметка на карте,
 s:8 - добавление пользователя в группу/канал
sd:9 - пользователь покинул группу/канал
sa:10 - добавление нового админа
sda:11 - удаление админа/ов
s3:12 - сообщение для админов группы/канала о заявке на вступление с возможностью подтверждения/отлклонения''';
	EXECUTE 'COMMENT ON COLUMN chat_msgs.stage IS ''1 - сообщение добавлено
2 - сообщение удалено
3 - администратор одобрил заявку на вступление в группу 
4 - администратор отклонил заявку на вступление в группу 
5 - администратор отклонил заявку на вступление в группу с блокировкой пользователя''';
	EXECUTE 'COMMENT ON TABLE chat_msgs IS ''Сообщения чатов''';
	EXECUTE 'COMMENT ON COLUMN chat_msgs.id IS ''Идентификатор сообщения''';
	EXECUTE 'COMMENT ON COLUMN chat_msgs.chat_groups_id IS ''Чат (chat_groups.id)''';
	EXECUTE 'COMMENT ON COLUMN chat_msgs.autor_id IS ''Автор (rep_users.user_id); для системных сообщений - пользователь, выполнивший действие''';
	EXECUTE 'COMMENT ON COLUMN chat_msgs.insdate IS ''Дата и время отправки''';
	EXECUTE 'COMMENT ON COLUMN chat_msgs.txt IS ''Содержимое по type:
1 - текст
2, 3 - ключ файла
6 - JSON {"txt":подпись,"files":[...]}
7 - JSON {"t":текст,"p":[широта,долгота]}
8-12 - id пользователей через запятую''';
	EXECUTE 'COMMENT ON COLUMN chat_msgs.upddate IS ''Дата и время последнего изменения (редактирование, реакция, удаление)''';
	EXECUTE 'COMMENT ON COLUMN chat_msgs.reacts IS ''Реакции: {"<эмодзи>":[user_id,...]}; NULL - реакций нет''';
	EXECUTE 'COMMENT ON COLUMN chat_msgs.parent_id IS ''Исходное сообщение (chat_msgs.id): на которое ответили или которое переслали (см. parent_type)''';

	EXECUTE 'CREATE TABLE IF NOT EXISTS rep_users_logs
		(
			user_id numeric(17,0) NOT NULL,
			action character varying(30) NOT NULL,
			params_new jsonb,
			params_old jsonb,
			ip character varying(96),
			user_id_changer numeric(17,0) NOT NULL,
			insdate timestamp with time zone NOT NULL,
			tab_name character varying(50) NOT NULL
		)';
		
	EXECUTE 'CREATE INDEX IF NOT EXISTS i_rep_users_logs_changer
    	ON rep_users_logs USING btree (user_id_changer,tab_name)';

	EXECUTE 'CREATE INDEX IF NOT EXISTS i_rep_users_logs_id_action
    	ON rep_users_logs USING btree (user_id, action, tab_name)';
	EXECUTE 'COMMENT ON TABLE rep_users_logs IS ''Журнал изменений пользователей, прав и настроек''';
	EXECUTE 'COMMENT ON COLUMN rep_users_logs.user_id IS ''Чья запись изменена: rep_users.user_id (для tab_name=rep_rights - rep_rights.rights_id)''';
	EXECUTE 'COMMENT ON COLUMN rep_users_logs."action" IS ''Действие: add, upd, del, updPwd, updEmail, updAttr, updSetting, addLdap, updLdap, activateLdap и др.''';
	EXECUTE 'COMMENT ON COLUMN rep_users_logs.params_new IS ''Новые значения''';
	EXECUTE 'COMMENT ON COLUMN rep_users_logs.params_old IS ''Прежние значения''';
	EXECUTE 'COMMENT ON COLUMN rep_users_logs.ip IS ''IP-адрес, с которого выполнено изменение''';
	EXECUTE 'COMMENT ON COLUMN rep_users_logs.user_id_changer IS ''Кто выполнил изменение (rep_users.user_id)''';
	EXECUTE 'COMMENT ON COLUMN rep_users_logs.insdate IS ''Дата и время изменения''';
	EXECUTE 'COMMENT ON COLUMN rep_users_logs.tab_name IS ''Изменённая таблица (rep_users, rep_users_rights, rep_rights, rep_users_settings)''';

	EXECUTE 'CREATE TABLE IF NOT EXISTS chat_pending_uploads (
  ticket text PRIMARY KEY,
  group_id numeric NOT NULL,
  user_id numeric NOT NULL,
  files jsonb NOT NULL,
  expires_at timestamptz NOT NULL,
  retry_at timestamptz
)';
	EXECUTE 'CREATE INDEX IF NOT EXISTS i_pending_expiry ON chat_pending_uploads (expires_at)';

	EXECUTE 'CREATE TABLE rep_users_email (
		user_id numeric(17) NOT NULL,
		email varchar(500) NOT NULL,
		code varchar(6) NOT NULL,
		ip varchar(39) NOT NULL,
		insdate timestamp with time zone NOT NULL,
		err_count numeric(2) NULL,
		purpose text NOT NULL CHECK (purpose IN (''register'',''reset'',''change'')),
		auth_id numeric(20),
		used_at timestamp with time zone,
		CONSTRAINT rep_users_email_pkey PRIMARY KEY (user_id, email, insdate)
	)';
	EXECUTE 'CREATE INDEX i_rep_users_email_latest ON rep_users_email(lower(email),purpose,insdate DESC)';
	EXECUTE 'COMMENT ON TABLE rep_users_email IS ''Коды подтверждения, отправленные на email (регистрация, повторная отправка кода, смена email); действует последний код''';
	EXECUTE 'COMMENT ON COLUMN rep_users_email.user_id IS ''Пользователь (rep_users.user_id)''';
	EXECUTE 'COMMENT ON COLUMN rep_users_email.email IS ''Email, на который отправлен код''';
	EXECUTE 'COMMENT ON COLUMN rep_users_email.code IS ''Код подтверждения (6 hex-символов, очищается при использовании)''';
	EXECUTE 'COMMENT ON COLUMN rep_users_email.ip IS ''IP-адрес запроса кода (при смене email в настройках - id сессии rep_users_auth.id)''';
	EXECUTE 'COMMENT ON COLUMN rep_users_email.insdate IS ''Дата и время отправки кода''';
	EXECUTE 'COMMENT ON COLUMN rep_users_email.err_count IS ''Число неверных вводов кода (не более 7)''';

	EXECUTE 'CREATE TABLE rep_users_auth (
		id NUMERIC(20,0) NOT NULL DEFAULT nextval(''rep_users_auth_sq''),
		user_id numeric(17) NOT NULL,    
		insdate timestamp with time zone NOT NULL,
		ip VARCHAR(96) NOT NULL,
		state bool DEFAULT true NOT NULL,
		updstate timestamp with time zone,
		is_system boolean NOT NULL DEFAULT false,
		vis_contacts bool DEFAULT true NOT NULL,
		pwa_endpoint text NULL,
		group_id numeric(9) NULL,
		key_socket text NULL,
		last_menu text NULL,
		lang varchar(5) NULL,
		pub_key text NULL,
		user_agent varchar(300) NULL,
		last_active timestamp with time zone NULL,
		expires_at timestamp with time zone NULL,
		CONSTRAINT pk_rep_users_auth_id PRIMARY KEY (id)
	)';
	EXECUTE 'CREATE INDEX i_rep_users_auth_key ON rep_users_auth(key_socket) WHERE key_socket IS NOT NULL';
	EXECUTE 'CREATE INDEX i_rep_users_auth_user_key ON rep_users_auth(user_id, last_active DESC) WHERE key_socket IS NOT NULL';
	EXECUTE 'CREATE INDEX i_rep_users_auth_u_s ON rep_users_auth USING btree (user_id, state)';
	EXECUTE 'CREATE INDEX i_rep_users_auth_pwa_endpoint ON rep_users_auth USING btree (pwa_endpoint)';
	EXECUTE 'COMMENT ON COLUMN rep_users_auth.state
    IS ''true - веб-сокет активен
false - веб-сокет отключен''';
	EXECUTE 'COMMENT ON COLUMN rep_users_auth.vis_contacts IS ''текущая видимость контактов/чатов''';
	EXECUTE 'COMMENT ON COLUMN rep_users_auth.pwa_endpoint IS ''ссылка на подписку для pwa push''';
	EXECUTE 'COMMENT ON TABLE rep_users_auth IS ''Сессии (входы) пользователей''';
	EXECUTE 'COMMENT ON COLUMN rep_users_auth.id IS ''Идентификатор сессии''';
	EXECUTE 'COMMENT ON COLUMN rep_users_auth.user_id IS ''Пользователь (rep_users.user_id)''';
	EXECUTE 'COMMENT ON COLUMN rep_users_auth.insdate IS ''Дата и время входа''';
	EXECUTE 'COMMENT ON COLUMN rep_users_auth.ip IS ''IP-адрес последнего подключения сессии''';
	EXECUTE 'COMMENT ON COLUMN rep_users_auth.updstate IS ''Дата и время последнего изменения state''';
	EXECUTE 'COMMENT ON COLUMN rep_users_auth.is_system IS ''true - state сброшен системой (при рассылке у сессии не оказалось открытого веб-сокета), false - сессия восстановлена пользователем''';
	EXECUTE 'COMMENT ON COLUMN rep_users_auth.group_id IS ''Открытый в сессии чат (chat_groups.id)''';
	EXECUTE 'COMMENT ON COLUMN rep_users_auth.key_socket IS ''Ключ сессии: данные сессии в redis (usr_<key_socket>), по нему находится веб-сокет сессии для рассылок''';
	EXECUTE 'COMMENT ON COLUMN rep_users_auth.last_menu IS ''Открытый в сессии раздел интерфейса''';
	EXECUTE 'COMMENT ON COLUMN rep_users_auth.lang IS ''Язык интерфейса сессии (ru, en, zh): выбор на странице входа/в настройках; язык писем пользователю. NULL - не передан''';
	EXECUTE 'COMMENT ON COLUMN rep_users_auth.pub_key IS ''Открытый ключ браузера ECDSA P-256 (SPKI DER base64) для криптографической привязки сессии''';
	EXECUTE 'COMMENT ON COLUMN rep_users_auth.user_agent IS ''User-Agent браузера/устройства (отображается пользователю в списке активных сессий)''';
	EXECUTE 'COMMENT ON COLUMN rep_users_auth.last_active IS ''Дата и время последней активности или продления сессии''';
	EXECUTE 'COMMENT ON COLUMN rep_users_auth.expires_at IS ''Срок истечения сессии (30 дней от создания, продлевается при активности)''';

	EXECUTE 'CREATE TABLE rep_users_pwa_subscriptions (
		endpoint text PRIMARY KEY,
		user_id numeric(17) NOT null,
		subscription jsonb NOT NULL,
		created_at timestamptz DEFAULT CURRENT_TIMESTAMP,
		updated_at timestamptz DEFAULT CURRENT_TIMESTAMP
	)';
	EXECUTE 'CREATE INDEX i_rep_users_pwa_subscriptions_user ON rep_users_pwa_subscriptions (user_id)';
	EXECUTE 'COMMENT ON TABLE rep_users_pwa_subscriptions IS ''Подписки браузеров на web push (PWA)''';
	EXECUTE 'COMMENT ON COLUMN rep_users_pwa_subscriptions.endpoint IS ''Адрес подписки в push-сервисе браузера (https), связь с rep_users_auth.pwa_endpoint''';
	EXECUTE 'COMMENT ON COLUMN rep_users_pwa_subscriptions.user_id IS ''Пользователь (rep_users.user_id)''';
	EXECUTE 'COMMENT ON COLUMN rep_users_pwa_subscriptions.subscription IS ''Подписка браузера (PushSubscription: endpoint, keys)''';
	EXECUTE 'COMMENT ON COLUMN rep_users_pwa_subscriptions.created_at IS ''Дата и время создания''';
	EXECUTE 'COMMENT ON COLUMN rep_users_pwa_subscriptions.updated_at IS ''Дата и время последнего обновления''';

	EXECUTE 'CREATE TABLE rep_users_photo
	(
		id numeric(19,0) NOT NULL DEFAULT nextval(''rep_users_photo_id_sq''),
		user_id numeric(17,0) NOT NULL,
		gen numeric(1,0) NULL,
		CONSTRAINT rep_users_photo_pkey PRIMARY KEY (id)
	)';

	EXECUTE 'CREATE INDEX IF NOT EXISTS i_rep_users_photo_user_id
    	ON rep_users_photo USING btree (user_id)';
	EXECUTE 'COMMENT ON TABLE rep_users_photo IS ''Фото (аватары) пользователей, файлы - на файловом сервере; не более 10 на пользователя''';
	EXECUTE 'COMMENT ON COLUMN rep_users_photo.id IS ''Идентификатор фото''';
	EXECUTE 'COMMENT ON COLUMN rep_users_photo.user_id IS ''Пользователь (rep_users.user_id)''';
	EXECUTE 'COMMENT ON COLUMN rep_users_photo.gen IS ''1 - основное (отображаемое) фото, 0 или NULL - остальные''';

	EXECUTE 'CREATE TABLE rep_users_test (
		user_id numeric(17) NOT NULL,
		insdate timestamptz NOT NULL,	
		CONSTRAINT pk_rep_users_test PRIMARY KEY (user_id,insdate)
	)';	
	EXECUTE 'COMMENT ON TABLE rep_users_test IS ''Тестовая таблица (кодом приложения не используется)''';
	EXECUTE 'COMMENT ON COLUMN rep_users_test.user_id IS ''Пользователь (rep_users.user_id)''';
	EXECUTE 'COMMENT ON COLUMN rep_users_test.insdate IS ''Дата и время записи''';

	EXECUTE 'CREATE TABLE chat_logs (
		user_id numeric(17) NOT NULL,
		"action" varchar(30) NOT NULL,
		params_new jsonb NULL,
		tab_name varchar(50) NOT NULL,
		params_old jsonb NULL,
		insdate timestamp with time zone NOT NULL,
    	auth_id numeric(20,0)
	)';
	
	EXECUTE 'CREATE INDEX i_chat_logs_id_action ON chat_logs USING btree (user_id, action, tab_name)';
	EXECUTE 'CREATE INDEX IF NOT EXISTS i_chat_logs_auth_id ON chat_logs USING btree (auth_id)';
	EXECUTE 'COMMENT ON TABLE chat_logs IS ''Журнал действий пользователей в чатах (группы, участники, админы, блокировки, экспорт сообщений, запреты звонков)''';
	EXECUTE 'COMMENT ON COLUMN chat_logs.user_id IS ''Кто выполнил действие (rep_users.user_id)''';
	EXECUTE 'COMMENT ON COLUMN chat_logs."action" IS ''Действие: add, upd, del, exportMsgs, callBanSet, callBansClear и др.''';
	EXECUTE 'COMMENT ON COLUMN chat_logs.params_new IS ''Новые значения (параметры действия)''';
	EXECUTE 'COMMENT ON COLUMN chat_logs.tab_name IS ''Изменённая таблица (chat_groups, chat_groups_members, chat_groups_admin, chat_users_block, chat_groups_block, chat_msgs, chat_call_bans)''';
	EXECUTE 'COMMENT ON COLUMN chat_logs.params_old IS ''Прежние значения''';
	EXECUTE 'COMMENT ON COLUMN chat_logs.insdate IS ''Дата и время действия''';
	EXECUTE 'COMMENT ON COLUMN chat_logs.auth_id IS ''Сессия, из которой выполнено действие (rep_users_auth.id)''';

	EXECUTE 'CREATE TABLE IF NOT EXISTS chat_users_block
		(
			creator_id numeric(17,0) NOT NULL,
    		user_id numeric(17,0) NOT NULL,
    		insdate timestamp with time zone NOT NULL,			
			CONSTRAINT chat_users_block_pkey PRIMARY KEY (creator_id,user_id)
		)';
	EXECUTE 'CREATE INDEX IF NOT EXISTS i_chat_users_block_crtr_id
		ON chat_users_block USING btree (creator_id)';	
	EXECUTE 'COMMENT ON TABLE chat_users_block IS ''Блокировки пользователей пользователями: заблокированный не находит заблокировавшего в поиске и не может добавить его в контакты, группы и каналы''';
	EXECUTE 'COMMENT ON COLUMN chat_users_block.creator_id IS ''Кто заблокировал (rep_users.user_id)''';
	EXECUTE 'COMMENT ON COLUMN chat_users_block.user_id IS ''Заблокированный пользователь (rep_users.user_id)''';
	EXECUTE 'COMMENT ON COLUMN chat_users_block.insdate IS ''Дата и время блокировки''';

	EXECUTE 'CREATE TABLE chat_groups_admin
		(
			id numeric(19,0) NOT NULL DEFAULT nextval(''chat_groups_admin_id_sq''),
			chat_groups_id numeric(9,0) NOT NULL,
			user_id numeric(17,0) NOT NULL,
			insdate timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
			status numeric(1,0) NOT NULL DEFAULT 1,
			creator_id numeric(17,0),
			CONSTRAINT chat_groups_admin_pkey PRIMARY KEY (id)
		)';
	EXECUTE 'CREATE UNIQUE INDEX IF NOT EXISTS i_chat_groups_admin_status
    	ON chat_groups_admin USING btree (chat_groups_id, user_id, status)';
	EXECUTE 'CREATE UNIQUE INDEX IF NOT EXISTS i_chat_groups_admin_cu
    	ON chat_groups_admin USING btree (chat_groups_id, user_id)';	
	EXECUTE 'COMMENT ON TABLE chat_groups_admin IS ''Администраторы групп/каналов (создатель добавляется при создании группы/канала)''';
	EXECUTE 'COMMENT ON COLUMN chat_groups_admin.id IS ''Идентификатор записи''';
	EXECUTE 'COMMENT ON COLUMN chat_groups_admin.chat_groups_id IS ''Группа/канал (chat_groups.id)''';
	EXECUTE 'COMMENT ON COLUMN chat_groups_admin.user_id IS ''Администратор (rep_users.user_id)''';
	EXECUTE 'COMMENT ON COLUMN chat_groups_admin.insdate IS ''Дата и время назначения''';
	EXECUTE 'COMMENT ON COLUMN chat_groups_admin.status IS ''1 - администратор
2 - приглашён, ожидает согласия пользователя''';
	EXECUTE 'COMMENT ON COLUMN chat_groups_admin.creator_id IS ''Кто назначил (rep_users.user_id); NULL - создатель группы/канала''';

	EXECUTE 'CREATE TABLE IF NOT EXISTS chat_groups_block
		(
			creator_id numeric(17,0) NOT NULL,
			group_id numeric(9,0) NOT NULL,
			insdate timestamp with time zone NOT NULL,
			CONSTRAINT chat_groups_block_pkey PRIMARY KEY (creator_id, group_id)
		)';
	EXECUTE 'CREATE INDEX IF NOT EXISTS i_chat_groups_block_crtr_id
		ON chat_groups_block USING btree (creator_id)';
	EXECUTE 'COMMENT ON TABLE chat_groups_block IS ''Группы/каналы, заблокированные пользователем: в них его больше не добавляют и не приглашают''';
	EXECUTE 'COMMENT ON COLUMN chat_groups_block.creator_id IS ''Кто заблокировал (rep_users.user_id)''';
	EXECUTE 'COMMENT ON COLUMN chat_groups_block.group_id IS ''Заблокированная группа/канал (chat_groups.id)''';
	EXECUTE 'COMMENT ON COLUMN chat_groups_block.insdate IS ''Дата и время блокировки''';

	EXECUTE 'CREATE TABLE IF NOT EXISTS chat_groups_user_settings (
		chat_groups_id numeric(9) NOT NULL,
		user_id numeric(17) NOT NULL,
		insdate timestamptz DEFAULT CURRENT_TIMESTAMP NULL,
		pwa_push boolean,
		CONSTRAINT chat_groups_user_settings_pkey PRIMARY KEY (chat_groups_id, user_id)
	)';	
	EXECUTE 'COMMENT ON TABLE chat_groups_user_settings IS ''Настройки пользователя для отдельного чата''';
	EXECUTE 'COMMENT ON COLUMN chat_groups_user_settings.chat_groups_id IS ''Чат (chat_groups.id)''';
	EXECUTE 'COMMENT ON COLUMN chat_groups_user_settings.user_id IS ''Пользователь (rep_users.user_id)''';
	EXECUTE 'COMMENT ON COLUMN chat_groups_user_settings.insdate IS ''Дата и время создания записи''';
	EXECUTE 'COMMENT ON COLUMN chat_groups_user_settings.pwa_push IS ''Получать push-уведомления чата: false - нет; true, NULL или нет записи - да''';

	EXECUTE 'CREATE TABLE chat_msgs_state (
		msg_id numeric(17,0) NOT NULL,
		user_id numeric(17) NOT NULL,
		state numeric(1) NULL,
		CONSTRAINT chat_msgs_state_pkey PRIMARY KEY (msg_id, user_id)
	)';
	EXECUTE 'COMMENT ON COLUMN chat_msgs_state.state IS ''Состояние сообщения
1 - создано
2 - доставлено
после прочтения удаляется запись''';
	EXECUTE 'COMMENT ON TABLE chat_msgs_state IS ''Непрочитанные сообщения получателей (после прочтения запись удаляется)''';
	EXECUTE 'COMMENT ON COLUMN chat_msgs_state.msg_id IS ''Сообщение (chat_msgs.id)''';
	EXECUTE 'COMMENT ON COLUMN chat_msgs_state.user_id IS ''Получатель (rep_users.user_id)''';

	--постоянные блокировки входа в личную комнату звонков (временные - в redis)
	EXECUTE 'CREATE TABLE IF NOT EXISTS chat_room_bans
		(
			owner_id numeric(17,0) NOT NULL,
			user_id numeric(17,0) NOT NULL,
			creator_id numeric(17,0) NOT NULL,
			insdate timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
			CONSTRAINT chat_room_bans_pkey PRIMARY KEY (owner_id, user_id)
		)';
	EXECUTE 'COMMENT ON TABLE chat_room_bans IS ''Постоянные блокировки входа в личную комнату звонков: owner_id - владелец комнаты, user_id - заблокированный, creator_id - кто заблокировал (организатор звонка)''';
	EXECUTE 'COMMENT ON COLUMN chat_room_bans.owner_id IS ''Владелец комнаты (rep_users.user_id)''';
	EXECUTE 'COMMENT ON COLUMN chat_room_bans.user_id IS ''Заблокированный пользователь (rep_users.user_id)''';
	EXECUTE 'COMMENT ON COLUMN chat_room_bans.creator_id IS ''Кто заблокировал - организатор звонка (rep_users.user_id)''';
	EXECUTE 'COMMENT ON COLUMN chat_room_bans.insdate IS ''Дата и время блокировки''';

	--запреты аудио/видео чата (форма администрирования): пользователь, группа или канал; target_id NULL - все
	EXECUTE 'CREATE TABLE IF NOT EXISTS chat_call_bans
		(
			target_type numeric(1,0) NOT NULL,
			target_id numeric(17,0) NULL,
			creator_id numeric(17,0) NOT NULL,
			insdate timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
			CONSTRAINT chat_call_bans_uk UNIQUE NULLS NOT DISTINCT (target_type, target_id),
			CONSTRAINT chat_call_bans_type_chk CHECK (target_type IN (1,2,3))
		)';
	EXECUTE 'COMMENT ON TABLE chat_call_bans IS ''Запреты аудио/видео чата, выданные администратором (снимаются все сразу кнопкой "Включить аудио/видео чат")''';
	EXECUTE 'COMMENT ON COLUMN chat_call_bans.target_type IS ''1 - пользователь (звонки с его участием), 2 - группа, 3 - канал (звонки в нём)''';
	EXECUTE 'COMMENT ON COLUMN chat_call_bans.target_id IS ''rep_users.user_id или chat_groups.id; NULL - все пользователи (аудио/видео чат отключён полностью), все группы или все каналы''';
	EXECUTE 'COMMENT ON COLUMN chat_call_bans.creator_id IS ''Администратор, выдавший запрет''';
	EXECUTE 'COMMENT ON COLUMN chat_call_bans.insdate IS ''Дата и время выдачи запрета''';

	--зарезервированные популярные имена: chat.setGroup не создаёт/не переименовывает группу/канал в имя из списка
	EXECUTE 'CREATE TABLE IF NOT EXISTS chat_groups_reserved_names
		(
			pos numeric(4,0) NOT NULL,
			lang varchar(5) NOT NULL DEFAULT ''ru'',
			name varchar(150) NULL,
			sysname varchar(100) NULL,
			insdate timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
			CONSTRAINT chat_groups_reserved_names_pkey PRIMARY KEY (pos, lang),
			CONSTRAINT chat_groups_reserved_names_chk CHECK ((name IS NOT NULL) OR (sysname IS NOT NULL))
		)';
	EXECUTE 'CREATE UNIQUE INDEX IF NOT EXISTS ui_chat_groups_reserved_names_name
		ON chat_groups_reserved_names USING btree (chat_name_norm(name))';
	EXECUTE 'CREATE UNIQUE INDEX IF NOT EXISTS ui_chat_groups_reserved_names_sysname
		ON chat_groups_reserved_names USING btree (chat_name_norm(sysname))';
	EXECUTE 'COMMENT ON TABLE chat_groups_reserved_names IS ''Зарезервированные популярные имена: группу/канал нельзя создать или переименовать в name (название на любом из языков интерфейса) или sysname (системное имя); сравнение через chat_name_norm (регистр, ё/е, пробелы, "_" и "-" не учитываются)''';
	EXECUTE 'COMMENT ON COLUMN chat_groups_reserved_names.pos IS ''Порядковый номер темы в списке (1 - самое популярное); у темы - строка на каждом языке''';
	EXECUTE 'COMMENT ON COLUMN chat_groups_reserved_names.lang IS ''Язык названия (ru, en, zh); системное имя (латиница) - в строке ru''';
	EXECUTE 'COMMENT ON COLUMN chat_groups_reserved_names.name IS ''Название группы/канала (NULL - не проверяется)''';
	EXECUTE 'COMMENT ON COLUMN chat_groups_reserved_names.sysname IS ''Системное имя (часть постоянной ссылки) группы/канала (NULL - не проверяется)''';
	EXECUTE 'COMMENT ON COLUMN chat_groups_reserved_names.insdate IS ''Дата и время добавления в список''';

	--40 самых популярных тематических имён (по тематикам каталогов каналов с наибольшей аудиторией и поиском)
	INSERT INTO chat_groups_reserved_names (pos, name, sysname) VALUES
		(1, 'Новости', 'news'),
		(2, 'Новости России', 'russia_news'),
		(3, 'Мировые новости', 'world_news'),
		(4, 'Политика', 'politics'),
		(5, 'Экономика', 'economy'),
		(6, 'Финансы', 'finance'),
		(7, 'Инвестиции', 'investments'),
		(8, 'Криптовалюта', 'crypto'),
		(9, 'Бизнес', 'business'),
		(10, 'Маркетинг', 'marketing'),
		(11, 'Работа', 'jobs'),
		(12, 'Вакансии', 'vacancies'),
		(13, 'Юмор', 'humor'),
		(14, 'Мемы', 'memes'),
		(15, 'Приколы', 'funny'),
		(16, 'Подслушано', 'podslushano'),
		(17, 'Блог', 'blog'),
		(18, 'Музыка', 'music'),
		(19, 'Кино', 'cinema'),
		(20, 'Фильмы', 'movies'),
		(21, 'Сериалы', 'series'),
		(22, 'Аниме', 'anime'),
		(23, 'Игры', 'games'),
		(24, 'Спорт', 'sport'),
		(25, 'Футбол', 'football'),
		(26, 'Технологии', 'tech'),
		(27, 'Программирование', 'programming'),
		(28, 'Образование', 'education'),
		(29, 'Наука', 'science'),
		(30, 'История', 'history'),
		(31, 'Книги', 'books'),
		(32, 'Психология', 'psychology'),
		(33, 'Здоровье', 'health'),
		(34, 'Красота', 'beauty'),
		(35, 'Мода', 'fashion'),
		(36, 'Кулинария', 'cooking'),
		(37, 'Путешествия', 'travel'),
		(38, 'Авто', 'cars'),
		(39, 'Знакомства', 'dating'),
		(40, 'Гороскоп', 'horoscope');
	--те же темы на других языках интерфейса (название проверяется на всех языках сразу)
	INSERT INTO chat_groups_reserved_names (pos, lang, name) VALUES
		(1, 'en', 'News'),
		(2, 'en', 'Russia News'),
		(3, 'en', 'World News'),
		(4, 'en', 'Politics'),
		(5, 'en', 'Economy'),
		(6, 'en', 'Finance'),
		(7, 'en', 'Investments'),
		(8, 'en', 'Cryptocurrency'),
		(9, 'en', 'Business'),
		(10, 'en', 'Marketing'),
		(11, 'en', 'Jobs'),
		(12, 'en', 'Vacancies'),
		(13, 'en', 'Humor'),
		(14, 'en', 'Memes'),
		(15, 'en', 'Funny'),
		(16, 'en', 'Overheard'),
		(17, 'en', 'Blog'),
		(18, 'en', 'Music'),
		(19, 'en', 'Cinema'),
		(20, 'en', 'Movies'),
		(21, 'en', 'Series'),
		(22, 'en', 'Anime'),
		(23, 'en', 'Games'),
		(24, 'en', 'Sports'),
		(25, 'en', 'Football'),
		(26, 'en', 'Technology'),
		(27, 'en', 'Programming'),
		(28, 'en', 'Education'),
		(29, 'en', 'Science'),
		(30, 'en', 'History'),
		(31, 'en', 'Books'),
		(32, 'en', 'Psychology'),
		(33, 'en', 'Health'),
		(34, 'en', 'Beauty'),
		(35, 'en', 'Fashion'),
		(36, 'en', 'Cooking'),
		(37, 'en', 'Travel'),
		(38, 'en', 'Cars'),
		(39, 'en', 'Dating'),
		(40, 'en', 'Horoscope'),
		(1, 'zh', '新闻'),
		(2, 'zh', '俄罗斯新闻'),
		(3, 'zh', '国际新闻'),
		(4, 'zh', '政治'),
		(5, 'zh', '经济'),
		(6, 'zh', '金融'),
		(7, 'zh', '投资'),
		(8, 'zh', '加密货币'),
		(9, 'zh', '商业'),
		(10, 'zh', '营销'),
		(11, 'zh', '工作'),
		(12, 'zh', '招聘'),
		(13, 'zh', '幽默'),
		(14, 'zh', '表情包'),
		(15, 'zh', '搞笑'),
		(16, 'zh', '树洞'),
		(17, 'zh', '博客'),
		(18, 'zh', '音乐'),
		(19, 'zh', '电影院'),
		(20, 'zh', '电影'),
		(21, 'zh', '电视剧'),
		(22, 'zh', '动漫'),
		(23, 'zh', '游戏'),
		(24, 'zh', '体育'),
		(25, 'zh', '足球'),
		(26, 'zh', '科技'),
		(27, 'zh', '编程'),
		(28, 'zh', '教育'),
		(29, 'zh', '科学'),
		(30, 'zh', '历史'),
		(31, 'zh', '书籍'),
		(32, 'zh', '心理学'),
		(33, 'zh', '健康'),
		(34, 'zh', '美容'),
		(35, 'zh', '时尚'),
		(36, 'zh', '烹饪'),
		(37, 'zh', '旅行'),
		(38, 'zh', '汽车'),
		(39, 'zh', '交友'),
		(40, 'zh', '星座');

    INSERT INTO rep_rights (rights_id, name, sysname)
    VALUES (1004, 'db.right.Admin', 'Admin');
    user_id_v:=nextval('rep_users_id_sq');
    --hash (NOT NULL): 128 случайных hex-символов, как при регистрации (по нему работает "Прочитано" из push-уведомлений);
    --gen_random_uuid() встроен в PostgreSQL 13+ (как в gen_room_key)
    INSERT INTO REP_USERS (user_id,fio, login, password, email, phone, status, hash)
 	 VALUES (user_id_v,'admin', 'admin', '$2a$10$A.6oNVSpds0uiBe9PwjgBe/.HQ.r5M.4O/rFXw5Rit.uk3O6Rw06C', NULL, NULL,4,
 	         replace(gen_random_uuid()::text||gen_random_uuid()::text||gen_random_uuid()::text||gen_random_uuid()::text,'-',''));
    INSERT INTO rep_users_rights (user_id, right_id)
    VALUES (user_id_v, 1004);

	--подписи - ключи перевода frontend/src/messages.js (переводит фронтенд)
	INSERT INTO rep_settings (id,"name",sysname,"group","type",valide_val) VALUES
		(1,'db.setting.addGroupsChannels','addGroupsChannels','db.settingGroup.privacy',1,'{
			"val":[
				{"value":1,"label":"db.settingVal.all"},
				{"value":2,"label":"db.settingVal.myContacts"},
				{"value":3,"label":"db.settingVal.nobody"}
			],
			"def":1
			}'
		),
		(2,'db.setting.addContantactsUsers','addContantactsUsers','db.settingGroup.privacy',1,'{
			"val":[
				{"value":1,"label":"db.settingVal.all"},
				{"value":2,"label":"db.settingVal.groupMembers"},
				{"value":3,"label":"db.settingVal.nobody"}
			],
			"def":1
			}'
		);
 END$$;

-- Запоминаем ключи в той же транзакции, даже если удаляют сначала журнал, а затем пользователя.
CREATE OR REPLACE FUNCTION queue_deleted_sessions() RETURNS trigger
LANGUAGE plpgsql AS $body$
BEGIN
  IF TG_TABLE_NAME='rep_users_auth' THEN
    INSERT INTO rep_session_sync(user_id,revoked_keys)
      SELECT user_id,array_agg(key_socket::text) FROM removed
       WHERE key_socket IS NOT NULL GROUP BY user_id;
  ELSE
    INSERT INTO rep_session_sync(user_id,revoked_keys)
      SELECT a.user_id,array_agg(a.key_socket::text)
        FROM rep_users_auth a JOIN removed r ON r.user_id=a.user_id
       WHERE a.key_socket IS NOT NULL GROUP BY a.user_id;

    UPDATE rep_users_auth a SET state=false,updstate=CURRENT_TIMESTAMP,key_socket=NULL,pwa_endpoint=NULL
      FROM removed r WHERE a.user_id=r.user_id AND a.key_socket IS NOT NULL;
  END IF;
  RETURN NULL;
END;
$body$;

CREATE OR REPLACE TRIGGER queue_deleted_auth AFTER DELETE ON rep_users_auth
  REFERENCING OLD TABLE AS removed FOR EACH STATEMENT EXECUTE FUNCTION queue_deleted_sessions();
CREATE OR REPLACE TRIGGER queue_deleted_users AFTER DELETE ON rep_users
  REFERENCING OLD TABLE AS removed FOR EACH STATEMENT EXECUTE FUNCTION queue_deleted_sessions();
