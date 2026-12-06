/*Миграция уже существующей БД (для новой БД всё создаётся в 02_createtable.sql):
  список зарезервированных популярных имён групп/каналов - chat.setGroup не даёт создать группу/канал
  (или переименовать в имя) из списка, ни по названию, ни по системному имени.
  Выполнить один раз под пользователем приложения (владельцем таблиц), повторный запуск безопасен
  (существующие записи и добавленные вручную не меняются):
    psql -v ON_ERROR_STOP=1 -U <PG_USER> -d <PG_DB> -f 05_chat_groups_reserved_names.sql
*/

--нормализация имени для сравнения: регистр (кириллица - явно, не зависит от локали БД), ё=е, без пробелов, "_" и "-"
CREATE OR REPLACE FUNCTION chat_name_norm(v text) RETURNS text
	LANGUAGE sql IMMUTABLE PARALLEL SAFE
	AS $f$ SELECT regexp_replace(translate(lower(v), 'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯё', 'абвгдеежзийклмнопрстуфхцчшщъыьэюяе'), '[[:space:]_-]+', '', 'g') $f$;

CREATE TABLE IF NOT EXISTS chat_groups_reserved_names
(
	pos numeric(4,0) NOT NULL,
	name varchar(150) NULL,
	sysname varchar(100) NULL,
	insdate timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT chat_groups_reserved_names_pkey PRIMARY KEY (pos),
	CONSTRAINT chat_groups_reserved_names_chk CHECK ((name IS NOT NULL) OR (sysname IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS ui_chat_groups_reserved_names_name
	ON chat_groups_reserved_names USING btree (chat_name_norm(name));
CREATE UNIQUE INDEX IF NOT EXISTS ui_chat_groups_reserved_names_sysname
	ON chat_groups_reserved_names USING btree (chat_name_norm(sysname));
COMMENT ON TABLE chat_groups_reserved_names IS 'Зарезервированные популярные имена: группу/канал нельзя создать или переименовать в name (название) или sysname (системное имя); сравнение через chat_name_norm (регистр, ё/е, пробелы, "_" и "-" не учитываются)';
COMMENT ON COLUMN chat_groups_reserved_names.pos IS 'Порядковый номер в списке (1 - самое популярное)';
COMMENT ON COLUMN chat_groups_reserved_names.name IS 'Название группы/канала (NULL - не проверяется)';
COMMENT ON COLUMN chat_groups_reserved_names.sysname IS 'Системное имя (часть постоянной ссылки) группы/канала (NULL - не проверяется)';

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
	(40, 'Гороскоп', 'horoscope')
ON CONFLICT DO NOTHING;
