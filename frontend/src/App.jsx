import React, { useState,useEffect,useLayoutEffect } from 'react';
import {HashRouter} from 'react-router-dom'
import { IntlProvider } from 'react-intl';
import Layout from './Layout';
import messages from './messages';
import './styles/App.scss';
import Enter from './Enter'
import ConnectionBanner from './components/ConnectionBanner';
import UpdateBanner from './components/UpdateBanner';
import {getAuthorization,offlineBoot,getAuth,delAuth} from './system.js';
import {Home} from './Main';
import useConnectionStore from './store/connection';
import {useLang,defLang,tx} from './i18n.js';

function App() {
  //язык интерфейса: выбор на странице входа/в настройках (i18n.js, localStorage)
  const locale=useLang((state)=>state.lang);
  const [numAuth,setNumAuthState]=useState(-1);
  const reconnectSeq=useConnectionStore((state)=>state.reconnectSeq);
  useEffect(()=>{
    if ((numAuth===offlineBoot) && (getAuth())) {
      setNumAuth(1);
    }
  },[numAuth,reconnectSeq]);
  const setNumAuth=(res)=>{
    if ((res===1) && (/^#(?:root|documentation|book|(?:(?:en|zh)-)?docs-.+)$/.test(window.location.hash))) {
      window.history.replaceState(null,'',`${window.location.pathname}${window.location.search}#/`);
    }
    setNumAuthState(res);
  };
  useEffect(() => {
    setAuth();
  },[]);
  useLayoutEffect(()=>{
    const publicPage=document.getElementById('public-page');
    if ((publicPage) && (numAuth!==-1)) {
      publicPage.hidden=((numAuth===1) || (numAuth===offlineBoot));
    }
  },[numAuth]);
  const setAuth=async()=> {
     if (numAuth===-1) {
       const res=await getAuthorization();
       setNumAuth(res);
     }
  }
  const caseStatus=function(numAuthIn) {
      // До завершения восстановления не открываем параллельно форму нового входа.
      if (numAuthIn===-1) {
        return null;
      }
      if (numAuthIn===offlineBoot) {
        return (
          <div className="app" data-testid="offline-shell">
            <main>
              <Home>
                <button type="button" className="messenger-home__contacts" onClick={delAuth}>{tx('exit')}</button>
              </Home>
            </main>
          </div>
        );
      }
      if (numAuthIn===1) {
        return (
          <HashRouter>
            <Layout setIsAuth={setNumAuth}/>
          </HashRouter>
        );
      }
      else {
        return (
          <HashRouter>
            <Enter setIsAuth={setNumAuth} showPushPrompt={numAuthIn===0}/>
          </HashRouter>
        );
      }
  }
  return (
    <IntlProvider locale={locale} defaultLocale={defLang} messages={messages[locale]}>
      <div className="app-banners">
        <ConnectionBanner isAuth={numAuth===1}/>
        <UpdateBanner/>
      </div>
      {caseStatus(numAuth)}
    </IntlProvider>
  );
}

export default App;
