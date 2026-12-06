/*Миграция уже существующей БД (для новой БД всё создаётся в 02_createtable.sql): английская и китайская версии интерфейса.
  - rep_users_auth.lang - язык интерфейса сессии (выбор на странице входа/в настройках, язык писем пользователю);
  - подписи прав и настроек в БД - ключи перевода frontend/src/messages.js вместо русского текста (переводит фронтенд);
  - зарезервированные имена групп/каналов на всех языках интерфейса (после 05_chat_groups_reserved_names.sql).
  Выполнить один раз под пользователем приложения (владельцем таблиц), повторный запуск безопасен:
    psql -v ON_ERROR_STOP=1 -U <PG_USER> -d <PG_DB> -f 08_i18n.sql
*/

ALTER TABLE rep_users_auth ADD COLUMN IF NOT EXISTS lang varchar(5) NULL;
COMMENT ON COLUMN rep_users_auth.lang IS 'Язык интерфейса сессии (ru, en, zh): выбор на странице входа/в настройках; язык писем пользователю. NULL - не передан';

--встроенное право: прежнее русское наименование -> ключ (переименованное администратором не трогаем)
UPDATE rep_rights
   SET name='db.right.Admin'
 WHERE rights_id=1004
   AND name='Администрирование пользователей';
COMMENT ON COLUMN rep_rights.name IS 'Наименование права: ключ перевода frontend/src/messages.js (db.right.*) или текст (права, добавленные администратором)';

--настройки пользователей (форма "Настройки"): наименование, раздел и подписи значений
UPDATE rep_settings
   SET name='db.setting.addGroupsChannels',
       "group"='db.settingGroup.privacy',
       valide_val='{"val":[{"value":1,"label":"db.settingVal.all"},{"value":2,"label":"db.settingVal.myContacts"},{"value":3,"label":"db.settingVal.nobody"}],"def":1}'
 WHERE sysname='addGroupsChannels'
   AND name='Добавление в группы и каналы';
UPDATE rep_settings
   SET name='db.setting.addContantactsUsers',
       "group"='db.settingGroup.privacy',
       valide_val='{"val":[{"value":1,"label":"db.settingVal.all"},{"value":2,"label":"db.settingVal.groupMembers"},{"value":3,"label":"db.settingVal.nobody"}],"def":1}'
 WHERE sysname='addContantactsUsers'
   AND name='Добавление в контакты другими пользователями';
COMMENT ON COLUMN rep_settings.name IS 'Наименование настройки (подпись в форме): ключ перевода frontend/src/messages.js (db.setting.*)';
COMMENT ON COLUMN rep_settings."group" IS 'Раздел формы настроек, в котором выводится настройка: ключ перевода frontend/src/messages.js (db.settingGroup.*)';
COMMENT ON COLUMN rep_settings.valide_val IS 'Допустимые значения: {"val":[{"value":число,"label":"ключ перевода db.settingVal.*"}],"def":значение по умолчанию}';

--зарезервированные имена групп/каналов (таблица из 05_chat_groups_reserved_names.sql): название проверяется на всех
--языках интерфейса - у каждой темы (pos) строка на каждом языке, системное имя (латиница) - только в строке ru
ALTER TABLE chat_groups_reserved_names ADD COLUMN IF NOT EXISTS lang varchar(5) NOT NULL DEFAULT 'ru';
DO $$
BEGIN
	--первичный ключ (pos) -> (pos, lang)
	IF EXISTS (SELECT 1
	             FROM pg_constraint
	            WHERE conname='chat_groups_reserved_names_pkey'
	              AND array_length(conkey,1)=1) THEN
		ALTER TABLE chat_groups_reserved_names DROP CONSTRAINT chat_groups_reserved_names_pkey;
		ALTER TABLE chat_groups_reserved_names ADD CONSTRAINT chat_groups_reserved_names_pkey PRIMARY KEY (pos, lang);
	END IF;
END$$;
COMMENT ON TABLE chat_groups_reserved_names IS 'Зарезервированные популярные имена: группу/канал нельзя создать или переименовать в name (название на любом из языков интерфейса) или sysname (системное имя); сравнение через chat_name_norm (регистр, ё/е, пробелы, "_" и "-" не учитываются)';
COMMENT ON COLUMN chat_groups_reserved_names.pos IS 'Порядковый номер темы в списке (1 - самое популярное); у темы - строка на каждом языке';
COMMENT ON COLUMN chat_groups_reserved_names.lang IS 'Язык названия (ru, en, zh); системное имя (латиница) - в строке ru';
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
	(40, 'zh', '星座')
ON CONFLICT DO NOTHING;
