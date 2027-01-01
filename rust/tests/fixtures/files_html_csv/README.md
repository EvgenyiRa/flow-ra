# Контрольные фикстуры файлов, HTML и CSV (задача 0.10)

- Сгенерировано на Node `v22.22.0` с реальными `file-type@22.4.0`, `xss@1.0.17`, `backend_l2/forApi/exportLabels.js`.
- Файлы ([file_vectors.json](file_vectors.json), каталог `samples/`): **24** проверок — пустые/короткие/обрезанные файлы, неверные расширения, OLE2 `application/x-cfb` (`.doc` разрешён, `.msi` запрещён), ELF/PE под чужим расширением, запрещённые расширения, MP4/WebM видеосообщения без расширения (12-байтная проверка `filesGetLong.js`).
- HTML/XSS ([html_xss_vectors.json](html_xss_vectors.json)): **19** примеров по трём политикам (`default`, `olap_hidden`, `olap_checkbox`) для сверки с `ammonia` на этапе 1.10.
- CSV + gzip ([csv_export_vectors.json](csv_export_vectors.json), [sample_export.csv](sample_export.csv), [sample_export.csv.gz](sample_export.csv.gz)): UTF-8 BOM, разделитель `;`, `CRLF`, экранирование формул (`=`, `+`, `-`, `@`, `\t`, `\r`), `exportLabels.clean`, RFC 6266 `Content-Disposition`, контрольные SHA-256.
