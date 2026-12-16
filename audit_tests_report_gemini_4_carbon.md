В отчёте playwright/src/playwright-report/index.html зафиксированы 2 падения (120 passed, 2 failed, остальные
  skipped — последующие тесты serial-набора auth.spec.ts):

  1. auth.spec.ts → chatSendMsgTxt: точка на карте (type=7) -> pwaMsg "Точка на карте"
  (playwright/src/tests/auth.spec.ts:901-925, playwright/src/tests/utils/helpers.ts:979-1034):
      • Причина: сам тест внутри try прошёл полностью, но focusPage(page2, blankPage) вызывался первый раз в
      try (восстановив оригинальный дескриптор и удалив window.__originalVisibilityDescriptor), а второй раз —
      безусловно в finally. При повторном вызове ветка else в focusPage выполняла delete Document.prototype.
      visibilityState, стирая нативный геттер браузера (document.visibilityState становился undefined), после
      чего waitForFunction падал по таймауту.
      • Исправление: из focusPage убрано удаление нативного Document.prototype.visibilityState (восстановление
      выполняется только если blurPage реально ставил мок), исправлена сигнатура page.waitForFunction(fn, null,
      { timeout }), а в finally теста добавлена проверка if (blankPage).
  2. securityStability.spec.ts → Коды email: разные назначения и сессии изолированы, погашенный код не
  открывает предыдущий (playwright/src/tests/securityStability.spec.ts:450-467):
      • Причина: модуль confirmEmailCode.js загружен через runIsolated (vm.runInNewContext), поэтому возвращает
      Promise из контекста VM. Матчер Playwright expect(...).rejects.toMatchObject({code:'23505'}) не
      распознаёт cross-realm Promise и падает с 'Promise {}' was returned (все остальные 14 сценариев
      securityStability.spec.ts прошли успешно).
      • Исправление: исключение 23505 перехватывается напрямую через try / catch с проверкой expect(sqlErr).
      toMatchObject({code:'23505'}).
  3. Дополнительно на упреждение в пропущенной хвостом части auth.spec.ts
  (playwright/src/tests/auth.spec.ts:1804-1806):
      • В шаге одобрения заявки в публичную группу проверка живого WebSocket-сообщения /Новый пользователь/
      переведена с page1 (одобрившего админа, которому setMsgTxt с gm.user_id != userObj.id рассылку не шлёт)
      на открытый чат участника page2.


  Так как playwright/src проброшен в контейнер playwright как /output, перезапускать контейнеры не нужно —
  можно сразу запускать прогон тестов.