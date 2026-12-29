import { lazy, Suspense } from 'react';
import {Link,Switch,Route} from 'react-router-dom';
import { CgMenuRound } from 'react-icons/cg';
import { FiArrowRight } from 'react-icons/fi';
import 'bootstrap/dist/css/bootstrap.min.css';

import useStoreChat from './store/chat';
import VideoChat,{VideoCallWindow} from './forms/VideoChat';
import Chat from './forms/Chat';
import ChatRe from './forms/ChatRe';
import RoomJoin from './forms/RoomJoin';

const Admin_users = lazy(() => import('./forms/admin/Users'));
const Settings = lazy(() => import('./forms/Settings'));
const BlockUsers = lazy(() => import('./forms/BlockUsers'));

import {getExistRight} from './system.js';
import {tx} from './i18n.js';
import {isSafari} from './browser.js';

//главная страница - компонент уровня модуля: объявленный внутри Main, он был бы новым типом на каждый рендер Main
//(сворачивание меню и т.п.), и React каждый раз перемонтировал бы страницу заново
export const Home=({showSidebar,children})=>(
  <section className="messenger-home">
    <div className={(isSafari)?'messenger-home__lips lips-soft-shimmer':'messenger-home__lips'} aria-hidden="true"/>
    <div className="messenger-home__intro">
      <h1 className="flow-wordmark">Flow<span>-ra</span></h1>
      <p>{tx('description')}</p>
      {children || <Link to="/videochatgen" className="messenger-home__contacts" onClick={()=>{
        useStoreChat.getState().setMenuType('videoChat');
        showSidebar();
      }}>
        {tx('contacts')} <FiArrowRight aria-hidden="true"/>
      </Link>}
    </div>
  </section>
);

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

      <button type="button" className="btn-toggle" onClick={handleShowSidebar} title={tx('sidebarTitle')} aria-label={tx('sidebarTitle')}>
        <CgMenuRound aria-hidden="true" />
      </button>

      <Switch>
        <Route exact path={['/','/videochatgen']}>
          <Home showSidebar={handleShowSidebar}/>
        </Route>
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
