# Как участвовать в проекте

Спасибо, что хотите помочь! Ошибки и предложения — в Issues, изменения — через pull request (merge request).

## Перед pull request

1. Проект запускается по инструкции из [README.md](README.md).
2. Изменение проверено вручную. Если оно затрагивает вход, чаты или звонки — прогнаны E2E-тесты (`./run_pw.sh`).
3. В описании pull request сказано, что и зачем изменено.

## Стиль кода

- Отступ 2 пробела, комментарии в коде на русском.
- Условия в скобках: `if ((a>0) && (b!==null))`, тернарный оператор `(cond)?a:b`.
- Присваивание без пробелов вокруг `=`: `const x=...`.
- Файлы `backend_l1/**`, `frontend/src/ws.js`, `frontend/src/system.js` используют переводы строк CRLF — сохраняйте их.
- Карта модулей и протоколов, а также известные подводные камни — в [CLAUDE.md](CLAUDE.md).

## Лицензирование вкладов (CLA)

Проект распространяется по AGPL-3.0, а автор также продаёт коммерческие лицензии. Поэтому, отправляя изменения (pull request, merge request, патч), вы подтверждаете, что:

1. изменения написаны вами, или у вас есть право их передать;
2. вы предоставляете автору проекта, Evgenyi Rassadnikov, бессрочную, безотзывную, всемирную, безвозмездную, неисключительную лицензию на использование, изменение и распространение ваших изменений, в том числе на других условиях и по коммерческой лицензии, с правом сублицензирования;
3. в составе проекта ваши изменения публикуются по лицензии AGPL-3.0.

**EN:** By submitting a contribution you confirm that you have the right to submit it, and you grant the project author (Evgenyi Rassadnikov) a perpetual, irrevocable, worldwide, royalty-free, non-exclusive license to use, modify, distribute and sublicense your contribution, including under other (commercial) license terms. Within this project your contribution is published under AGPL-3.0.
