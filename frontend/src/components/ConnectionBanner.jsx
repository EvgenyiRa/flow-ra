import React from 'react';
import { FiWifiOff, FiRefreshCw } from 'react-icons/fi';
import useConnectionStore from '../store/connection';
import { useLang, tx } from '../i18n.js';

//Индикатор состояния соединения: «Нет соединения» / «Подключение…»
function ConnectionBanner({isAuth}) {
  const status=useConnectionStore((state)=>state.status);
  //перерисовка при смене языка
  useLang((state)=>state.lang);

  if (status==='connected') {
    return null;
  }
  //на странице входа до авторизации без сохранённой сессии показываем только «Нет соединения» (офлайн)
  if ((!isAuth) && (status==='connecting') && (!localStorage.getItem('keyAuth'))) {
    return null;
  }
  const isOffline=(status==='offline');
  return (
    <div
      className={`connection-banner connection-banner--${status}`}
      role="status"
      aria-live="polite"
      data-testid="connection-status"
      data-status={status}
    >
      {(isOffline)?<FiWifiOff className="connection-banner__icon" aria-hidden="true"/>:<FiRefreshCw className="connection-banner__icon connection-banner__icon--spin" aria-hidden="true"/>}
      <span>{tx((isOffline)?'conn.offline':'conn.connecting')}</span>
    </div>
  );
}

export default ConnectionBanner;
