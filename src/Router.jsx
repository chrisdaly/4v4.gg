import React, { Suspense, lazy, useEffect } from "react";
import { BrowserRouter, Route, Switch, Link, Redirect } from "react-router-dom";
import ErrorBoundary from "./components/ErrorBoundary";
import Navbar from "./components/Navbar";
import PeonLoader from "./components/PeonLoader";
import { ThemeProvider } from "./lib/ThemeContext";
import useAdmin from "./lib/useAdmin";

// Homepage loaded eagerly (initial route)
import Home from "./pages/Home";
import PlayerGate from "./components/profile/PlayerGate";
const Observatory = lazy(() => import("./pages/Observatory"));

// Core nav pages - lazy-loaded but preloaded after first paint
const pageImports = {
  ongoing: () => import("./pages/OngoingGames"),
  finished: () => import("./pages/RecentlyFinished"),
  ladder: () => import("./pages/Ladder"),
  stats: () => import("./pages/Stats"),
  chat: () => import("./pages/Chat"),
  player: () => import("./pages/PlayerProfile"),
  news: () => import("./pages/News"),
  clips: () => import("./pages/Clips"),
};

const OngoingGames = lazy(pageImports.ongoing);
const RecentlyFinished = lazy(pageImports.finished);
const Ladder = lazy(pageImports.ladder);
const Stats = lazy(pageImports.stats);
const Chat = lazy(pageImports.chat);
const PlayerProfile = lazy(pageImports.player);
const News = lazy(pageImports.news);
const FinishedGamePage = lazy(() => import("./pages/FinishedGamePage"));
const PlayerStream = lazy(() => import("./pages/PlayerStream"));
const MyStreamPage = lazy(() => import("./pages/MyStreamPage"));
const ChatSearch = lazy(() => import("./pages/ChatSearch"));
const Blog = lazy(() => import("./pages/Blog"));
const BlogPost = lazy(() => import("./pages/BlogPost"));
const Clips = lazy(pageImports.clips);
const Hotkeys = lazy(() => import("./pages/Hotkeys"));
const Replay = lazy(() => import("./pages/Replay"));
const ReplayLab = lazy(() => import("./pages/ReplayLab"));
const BlurbLab = lazy(() => import("./pages/BlurbLab"));
const StoryDesk = lazy(() => import("./pages/StoryDesk"));
const Upload = lazy(() => import("./pages/Upload"));
const ReplayViewer = lazy(() => import("./pages/ReplayViewer"));
const ReplayAnalysis = lazy(() => import("./pages/ReplayAnalysis"));

// Overlay pages (lazy-loaded)
const OverlayIndex = lazy(() => import("./pages/overlay/OverlayIndex"));
const MatchOverlayPage = lazy(() => import("./pages/overlay/MatchOverlayPage"));
const OverlayGuide = lazy(() => import("./pages/overlay/OverlayGuide"));
const CardOverlayPage = lazy(() => import("./pages/overlay/CardOverlayPage"));
const CardOverlayLab  = lazy(() => import("./pages/overlay/CardOverlayLab"));
// Future: Player and Last Game overlays (components kept in pages/overlay/)
// const PlayerOverlayPage = lazy(() => import("./pages/overlay/PlayerOverlayPage"));
// const LastGameOverlayPage = lazy(() => import("./pages/overlay/LastGameOverlayPage"));

// Dev/demo pages (lazy-loaded)
const StyleReference = lazy(() => import("./pages/StyleReference"));
const IconDemo = lazy(() => import("./pages/IconDemo"));
const Assets = lazy(() => import("./pages/Assets"));
const Admin = lazy(() => import("./pages/Admin"));
const DevTools = lazy(() => import("./pages/DevTools"));
const Themes = lazy(() => import("./pages/Themes"));
const FaviconMockups = lazy(() => import("./pages/FaviconMockups"));
const Signatures = lazy(() => import("./pages/Signatures"));
const Lab = lazy(() => import("./pages/Lab"));
const GlyphLab = lazy(() => import("./pages/GlyphLab"));
const IconPicker = lazy(() => import("./pages/IconPicker"));

// Preload core nav pages after initial paint so they're instant on click
const preloadCorePages = () => {
  const load = () => Object.values(pageImports).forEach(fn => fn());
  if (window.requestIdleCallback) {
    window.requestIdleCallback(load, { timeout: 2000 });
  } else {
    setTimeout(load, 2000);
  }
};

const PageLoader = () => (
  <div className="page-loader fade-in">
    <PeonLoader />
  </div>
);

// Theme overlay removed - new visitors get the default theme
// and can pick one from the Themes page whenever they want.

const Preloader = () => {
  useEffect(() => { preloadCorePages(); }, []);
  return null;
};

const PrivateRoute = ({ component: Component, ...rest }) => {
  const { adminKey } = useAdmin();
  return (
    <Route {...rest} render={() => adminKey ? <Component /> : <Redirect to="/" />} />
  );
};

const Router = () => (
  <BrowserRouter>
    <ThemeProvider>
      <Preloader />
      <Switch>
        {/* Stream overlays - no Navbar (actual OBS sources) */}
        <Route path="/overlay/match">
          <Suspense fallback={<PageLoader />}><MatchOverlayPage /></Suspense>
        </Route>
        <Route path="/overlay/card/:tag?">
          <Suspense fallback={null}><CardOverlayPage /></Suspense>
        </Route>
        <Route path="/overlay/card-lab">
          <Suspense fallback={null}><CardOverlayLab /></Suspense>
        </Route>
        <Route path="/stream/:tag?">
          <Suspense fallback={<PageLoader />}><PlayerStream /></Suspense>
        </Route>
        <Route path="/mystream">
          <Suspense fallback={<PageLoader />}><MyStreamPage /></Suspense>
        </Route>
        {/* Chat v2 owns the full viewport: no Navbar (Chat.jsx assumes --nav-height 0) */}
        <Route path="/chat">
          <ErrorBoundary>
            <Suspense fallback={<PageLoader />}><Chat /></Suspense>
          </ErrorBoundary>
        </Route>

        {/* All other pages - Navbar stays mounted, only content suspends */}
        <Route>
          <Navbar />
          <ErrorBoundary>
            <Suspense fallback={<PageLoader />}>
              <Switch>
                <Route exact path="/" component={Home} />
                <Route path="/observatory" component={Observatory} />
                <Route path="/news" component={News} />
                <Route path="/live" component={OngoingGames} />
                <Redirect from="/ongoing" to="/live" />
                <Route path="/finished" component={RecentlyFinished} />
                <Route path="/ladder" component={Ladder} />
                <Route path="/stats" component={Stats} />
                {/* Keyed on the path so each player gets a fresh page. Reused across
                    players, the page kept the last one's avatar and quote on
                    screen while the next one loaded. The season in the query
                    string is not part of the key: changing it keeps the page. */}
                <Route
                  path="/player"
                  render={(props) => (
                    <PlayerGate key={props.location.pathname.toLowerCase()}>
                      <PlayerProfile {...props} />
                    </PlayerGate>
                  )}
                />
                <Route path="/match/:matchId?" component={FinishedGamePage} />
                <Route exact path="/blog" component={Blog} />
                <Route path="/blog/:slug" component={BlogPost} />
                <Route path="/style" component={StyleReference} />
                <Route path="/icons" component={IconDemo} />
                <Route path="/assets" component={Assets} />
                <Route path="/search" component={ChatSearch} />
                <Route path="/clips" component={Clips} />
                <Route path="/hotkeys" component={Hotkeys} />
                <Route path="/themes" component={Themes} />
                <Route path="/admin" component={Admin} />
                <Route path="/cover-art" component={DevTools} />
                <Route path="/favicons" component={FaviconMockups} />
                <PrivateRoute path="/lab" component={Lab} />
                <PrivateRoute path="/signatures" component={Signatures} />
                <PrivateRoute path="/glyph-lab" component={GlyphLab} />
                <Route path="/icon-picker" component={IconPicker} />

                <PrivateRoute path="/truesight" component={ReplayLab} />
                <Redirect from="/replay-lab" to="/truesight" />
                <PrivateRoute path="/blurb-lab" component={BlurbLab} />
                <PrivateRoute path="/news-desk" component={StoryDesk} />
                <Route path="/upload" component={Upload} />
                <Route path="/replay/:id" component={ReplayAnalysis} />
                <Route exact path="/replay" component={Replay} />
                <Route path="/replay-viewer" component={ReplayViewer} />

                {/* Overlay setup pages (with navbar) */}
                <Route exact path="/overlay" component={OverlayIndex} />
                <Route exact path="/overlay/guide" component={OverlayGuide} />

                {/* 404 catch-all */}
                <Route>
                  <div className="not-found-page">
                    <h1 className="not-found-title">404</h1>
                    <p className="not-found-text">Page not found</p>
                    <Link to="/" className="not-found-link">Back to home</Link>
                  </div>
                </Route>
              </Switch>
            </Suspense>
          </ErrorBoundary>
        </Route>
      </Switch>
    </ThemeProvider>
  </BrowserRouter>
);

export default Router;
