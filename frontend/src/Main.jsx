import { lazy, Suspense } from 'react';
import {Switch,Route} from 'react-router-dom';
import { useIntl } from 'react-intl';
import { CgMenuRound } from 'react-icons/cg';
import 'bootstrap/dist/css/bootstrap.min.css';

import logo from './img/logo.png';

import VideoChatGen from './forms/VideoChatGen';
import VideoChat,{VideoCallWindow} from './forms/VideoChat';
import Chat from './forms/Chat';
import ChatRe from './forms/ChatRe';
import RoomJoin from './forms/RoomJoin';

const Admin_users = lazy(() => import('./forms/admin/Users'));
const Settings = lazy(() => import('./forms/Settings'));
const BlockUsers = lazy(() => import('./forms/BlockUsers'));

import {getExistRight} from './system.js';
import {tx} from './i18n.js';

//главная страница - компонент уровня модуля: объявленный внутри Main, он был бы новым типом на каждый рендер Main
//(сворачивание меню и т.п.), и React каждый раз перемонтировал бы страницу заново
const Home = () => {
  const intl = useIntl();
  return (
    <div style={{color:'white'}}>
      <style>
        {`header {
          display: flex;
          align-items: center;
          gap: 20px;
          padding: 30px 80px;
          background: rgba(0, 0, 0, 0.1);
          backdrop-filter: blur(10px);
          /*border-bottom: 1px solid rgba(255, 255, 255, 0.1);*/
          border-radius: 1rem 1rem 0 0;
      }      
      header h1 {
          font-size: 2.5rem;
          font-weight: 700;
          color: #fff;
          text-shadow: 
              0 0 10px rgba(102, 126, 234, 0.8),
              0 0 20px rgba(102, 126, 234, 0.5),
              0 0 30px rgba(240, 147, 251, 0.3);
          animation: glow 3s ease-in-out infinite alternate;
      }
      @keyframes glow {
          from {
              text-shadow: 
                  0 0 10px rgba(102, 126, 234, 0.8),
                  0 0 20px rgba(102, 126, 234, 0.5);
          }
          to {
              text-shadow: 
                  0 0 20px rgba(102, 126, 234, 1),
                  0 0 30px rgba(240, 147, 251, 0.8),
                  0 0 40px rgba(246, 211, 101, 0.5);
          }
      }
      header h1 img {
          width: 80px;
          height: 80px;
          border-radius: 20px;
          box-shadow: 0 8px 32px rgba(102, 126, 234, 0.4);
          transition: transform 0.3s ease, box-shadow 0.3s ease;
      }
      header h1 img:hover {
          transform: scale(1.05) rotate(5deg);
          box-shadow: 0 12px 40px rgba(102, 126, 234, 0.6);
      }
      header p {
          margin: 0;
          font-family: 'Inter', sans-serif;
          font-size: 1.2rem;
          font-weight: 300;
          color: rgba(255, 255, 255, 0.7);
          letter-spacing: 1px;
          text-transform: uppercase;
          padding-left: 95px; /* Выравнивание под логотипом */
      }
      /* Адаптивность для мобильных */
      @media (max-width: 768px) {
          header {
              flex-direction: column;
              text-align: center;
              padding: 20px;
          }
          
          header h1 {
              font-size: 2rem;
          }
          
          header p {
              padding-left: 0;
              font-size: 1rem;
          }
      }`}
      </style>
      <header>
        <h1>
          <img width={80} src={logo} alt="WEB-OLAP logo" /> {intl.formatMessage({ id: 'title' })}
        </h1>
        <p>{intl.formatMessage({ id: 'description' })}</p>

      </header>

    </div>
  );
}

const Main = ({
  rtl,
  image,
  toggled,
  handleShowSidebar,
  handleRtlChange,
  handleImageChange,
  userInfo
}) => {
  return (
    <main>

      <div className="btn-toggle" onClick={() => handleShowSidebar()} title={tx('sidebarTitle')}>
        <CgMenuRound />
      </div>

      <Switch>
        <Route exact path='/' component={Home}/>
      </Switch>      
      <Switch>
        <Route exact path='/videochatgen' component={Home}/>
      </Switch>
      <Switch>
        <Route exact path='/videochat' component={VideoChat}/>
      </Switch>
      <Switch>
        <Route exact path='/chat/:group_id' component={Chat}/>
      </Switch>
      <Switch>
        <Route exact path='/g/:group_sysname' component={ChatRe}/>
      </Switch>
      <Switch>
        <Route exact path='/c/:group_sysname' component={ChatRe}/>
      </Switch>
      <Switch>
        {/*вход в личную комнату аудио/видео звонков по ссылке*/}
        <Route exact path='/room/:room_key' component={RoomJoin}/>
      </Switch>
      <Suspense fallback={<div>{tx('common.loading')}</div>}>
        <Switch>
          <Route exact path='/settings' component={Settings}/>
        </Switch>
      </Suspense>
      <Suspense fallback={<div>{tx('common.loading')}</div>}>  
        <Switch>
          <Route exact path='/block_users' component={BlockUsers}/>
        </Switch>
      </Suspense>        
      {(getExistRight('Admin'))?
        <Suspense fallback={<div>{tx('common.loading')}</div>}>
          <Switch>
            <Route exact path='/admin' component={Admin_users}/>
          </Switch>
        </Suspense>        
        :<></>
      }
      {/*окно аудио/видео звонков (входящие/исходящие), звонки начинаются из чата*/}
      <VideoCallWindow/>
    </main>
  );
};

export default Main;
