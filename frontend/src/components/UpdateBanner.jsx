import React from 'react';
import { FiRefreshCw, FiX } from 'react-icons/fi';
import { useSwUpdateStore } from '../swUpdate.js';
import { useLang, tx } from '../i18n.js';

// Баннер доступного обновления PWA: активирует ожидающий Service Worker по нажатию «Обновить»,
// не прерывая идущий звонок или набор сообщения без согласия пользователя.
function UpdateBanner() {
  const updateReady=useSwUpdateStore((state)=>state.updateReady);
  const applying=useSwUpdateStore((state)=>state.applying);
  const dismissed=useSwUpdateStore((state)=>state.dismissed);
  const applyUpdate=useSwUpdateStore((state)=>state.applyUpdate);
  const dismissUpdate=useSwUpdateStore((state)=>state.dismissUpdate);
  //перерисовка при смене языка
  useLang((state)=>state.lang);

  if ((!updateReady) || (dismissed)) {
    return null;
  }
  return (
    <div
      className="update-banner"
      role="status"
      aria-live="polite"
      data-testid="sw-update-banner"
      data-applying={(applying)?'true':'false'}
    >
      <FiRefreshCw className={`update-banner__icon${(applying)?' connection-banner__icon--spin':''}`} aria-hidden="true"/>
      <span className="update-banner__text">{tx('sw.updateAvailable')}</span>
      <button
        type="button"
        className="update-banner__btn"
        disabled={applying}
        onClick={()=>applyUpdate()}
      >
        {tx((applying)?'sw.updating':'sw.updateAction')}
      </button>
      {(!applying) && (
        <button
          type="button"
          className="update-banner__close"
          aria-label={tx('sw.updateDismiss')}
          title={tx('sw.updateDismiss')}
          onClick={()=>dismissUpdate()}
        >
          <FiX aria-hidden="true"/>
        </button>
      )}
    </div>
  );
}

export default UpdateBanner;
