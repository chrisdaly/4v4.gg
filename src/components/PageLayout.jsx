import styled from 'styled-components';

const PageOuter = styled.div`
  min-height: ${props => props.$fullHeight ? 'calc(100vh - var(--nav-height))' : '100vh'};
  padding: var(--space-8) var(--space-8) calc(var(--space-12) * 2);
  ${props => props.$fullHeight && `
    display: flex;
    flex-direction: column;
  `}
  ${props => props.$overlay && `
    background: rgba(10, 8, 6, 0.6);
    backdrop-filter: blur(12px);
  `}

  @media (max-width: 600px) {
    padding: var(--space-8) var(--space-4) calc(var(--space-12) + var(--space-4));
  }
`;

const HeaderWrap = styled.div`
  width: 100%;
  max-width: ${props => props.$maxWidth || "1200px"};
  margin: 0 auto;
`;

const ThemedBox = styled.div`
  background: var(--theme-bg, var(--surface-1));
  border: var(--theme-border, 1px solid var(--grey-mid));
  border-image: var(--theme-border-image, none);
  border-radius: var(--radius-xl);
  width: 100%;
  max-width: ${props => props.$maxWidth || "1200px"};
  margin: 0 auto;
  backdrop-filter: var(--theme-blur, none);
  box-shadow: var(--theme-shadow, none);
  padding: var(--space-4);
  ${props => props.$fullHeight && `
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  `}
  ${props => props.$flat && `
    background: none;
    border: none;
    border-image: none;
    box-shadow: none;
    backdrop-filter: none;
    padding: 0;
  `}
`;

/**
 * PageLayout - standardized page wrapper with theme support.
 *
 * @param {string}  maxWidth  - themed container max-width (default "1200px")
 * @param {boolean} fullHeight - fill viewport height (for scrollable content like Ladder)
 * @param {boolean} bare - skip ThemedBox, render children directly (for pages with per-item theming)
 * @param {boolean} flat - keep the container width but drop its frame (content already has its own sections)
 * @param {boolean} overlay - dark frosted overlay background
 * @param {React.ReactNode} header - content above the themed container (e.g. page title, filters)
 * @param {string}  className - extra class on the themed container
 * @param {React.ReactNode} children - content inside the themed container
 */
export const PageLayout = ({ maxWidth, fullHeight, bare, flat, overlay, header, className, children }) => (
  <PageOuter $fullHeight={fullHeight} $overlay={overlay}>
    {header && (
      <HeaderWrap $maxWidth={maxWidth}>
        {header}
      </HeaderWrap>
    )}
    {bare ? (
      children
    ) : (
      <ThemedBox $maxWidth={maxWidth} $fullHeight={fullHeight} $flat={flat} className={className}>
        {children}
      </ThemedBox>
    )}
  </PageOuter>
);

/**
 * PageHero - shared page header. One row: title, inline meta (children),
 * controls pushed right (actions); the lead sits on its own line below.
 * Data pages use the compact title; editorial pages (blog, news) pass lg.
 * The nav already says where you are, so the eyebrow is not rendered.
 *
 * @param {React.ReactNode} title     - heading (string or JSX)
 * @param {string}          lead      - subtitle paragraph
 * @param {boolean}         lg        - larger title variant (for editorial pages)
 * @param {React.ReactNode} actions   - controls on the title row, right-aligned
 * @param {string}          className - extra class on the wrapper
 * @param {React.ReactNode} children  - inline meta next to the title (counts, tabs)
 */
const HeroWrap = styled.header`
  margin-bottom: var(--space-6);
  text-align: left;
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: var(--space-3) var(--space-6);
`;

const HeroTitle = styled.h1`
  font-family: var(--font-display);
  font-size: ${props => props.$lg ? 'clamp(2.4rem, 5.5vw, 3.8rem)' : 'clamp(1.9rem, 4vw, 2.5rem)'};
  color: ${props => props.$lg ? 'var(--gold)' : 'var(--parchment)'};
  line-height: 1.05;
  margin: 0;
  font-weight: normal;
  text-shadow: 0 2px 16px rgba(0, 0, 0, 0.8);
  display: flex;
  align-items: center;
  gap: var(--space-3);
`;

const HeroMeta = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2) var(--space-4);
  padding-bottom: 3px;
  min-width: 0;
`;

const HeroActions = styled.div`
  margin-left: auto;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2) var(--space-3);
`;

// Full-width row so the lead always wraps under the title row
const HeroLeadRow = styled.div`
  flex: 0 0 100%;
`;

const HeroLead = styled.p`
  font-family: var(--font-body);
  font-size: var(--text-sm);
  color: var(--grey-light);
  max-width: 62ch;
  line-height: 1.6;
  margin: 0;
`;

export const PageHero = ({ title, lead, lg, actions, className, children }) => (
  <HeroWrap className={className}>
    {title && <HeroTitle $lg={lg}>{title}</HeroTitle>}
    {children && <HeroMeta>{children}</HeroMeta>}
    {actions && <HeroActions>{actions}</HeroActions>}
    {lead && <HeroLeadRow><HeroLead>{lead}</HeroLead></HeroLeadRow>}
  </HeroWrap>
);

export default PageLayout;
