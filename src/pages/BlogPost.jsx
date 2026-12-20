import React, { Suspense, lazy, useMemo, useState, useEffect } from "react";
import { useParams, Link } from "react-router-dom";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import PeonLoader from "../components/PeonLoader";
import { blogPosts } from "../lib/blogPosts";
import useAdmin from "../lib/useAdmin";
import { PageLayout } from "../components/PageLayout";
import { Button } from "../components/ui";
import "../styles/pages/Blog.css";

const RELAY_URL =
  import.meta.env.VITE_CHAT_RELAY_URL || "https://4v4gg-chat-relay.fly.dev";

const BlogPost = () => {
  const { slug } = useParams();
  const { adminKey, isAdmin } = useAdmin();

  // Check legacy component posts first
  const legacyPost = blogPosts.find((p) => p.slug === slug);
  const PostComponent = useMemo(
    () => (legacyPost?.component ? lazy(legacyPost.component) : null),
    [legacyPost]
  );

  // For non-legacy posts, fetch from API
  const [dbPost, setDbPost] = useState(null);
  const [loading, setLoading] = useState(!legacyPost);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    if (legacyPost) return;
    const headers = isAdmin ? { "X-API-Key": adminKey } : {};
    fetch(`${RELAY_URL}/api/blog/${slug}`, { headers })
      .then((r) => {
        if (!r.ok) throw new Error("Not found");
        return r.json();
      })
      .then((data) => {
        if (data.error) throw new Error(data.error);
        setDbPost(data);
        setLoading(false);
      })
      .catch(() => {
        setNotFound(true);
        setLoading(false);
      });
  }, [slug, legacyPost, isAdmin, adminKey]);

  const handleTogglePublish = () => {
    fetch(`${RELAY_URL}/api/blog/${slug}/publish`, {
      method: "PUT",
      headers: { "X-API-Key": adminKey },
    })
      .then((r) => r.json())
      .then((data) => {
        if (data.ok) {
          setDbPost((prev) => ({ ...prev, published: data.published ? 1 : 0 }));
        }
      })
      .catch(() => {});
  };

  // Component post. The header is rendered here rather than inside each post,
  // so a component post and a markdown one carry the same furniture.
  if (legacyPost && PostComponent) {
    return (
      <PageLayout maxWidth="1200px" bare>
        <div className="bl-content">
          <Link to="/blog" className="bl-back">&larr; Blog</Link>
          {legacyPost.tags?.length > 0 && (
            <div className="bl-card-tags" style={{ marginBottom: "var(--space-4)" }}>
              {legacyPost.tags.map((tag) => (
                <span key={tag} className="bl-card-tag">{tag}</span>
              ))}
            </div>
          )}
          {/* description is the index card's summary, not a standfirst: on the
              page the headline and the lede already carry it */}
          <h1 className="bl-article-title">{legacyPost.title}</h1>
          <div style={{ marginBottom: "var(--space-6)" }}>
            <span className="bl-card-tag">{legacyPost.date}</span>
          </div>
        </div>
        <Suspense
          fallback={
            <div className="page-loader fade-in">
              <PeonLoader />
            </div>
          }
        >
          <PostComponent />
        </Suspense>
      </PageLayout>
    );
  }

  // Loading
  if (loading) {
    return (
      <PageLayout maxWidth="1200px" bare>
        <div className="page-loader fade-in"><PeonLoader /></div>
      </PageLayout>
    );
  }

  // Not found
  if (notFound || !dbPost) {
    return (
      <div className="not-found-page">
        <h1 className="not-found-title">404</h1>
        <p className="not-found-text">Post not found</p>
        <Link to="/blog" className="not-found-link">Back to blog</Link>
      </div>
    );
  }

  // Markdown post from DB - compact article header matching legacy posts
  return (
    <PageLayout maxWidth="1200px" bare>
      <div className="bl-content">
        <Link to="/blog" className="bl-back">&larr; Blog</Link>
        <div className="bl-card-tags" style={{ marginBottom: "var(--space-4)" }}>
          {dbPost.tags?.map((tag) => (
            <span key={tag} className="bl-card-tag">{tag}</span>
          ))}
        </div>
        <h1 className="bl-article-title">{dbPost.title}</h1>
        <div style={{ marginBottom: "var(--space-6)" }}>
          <span className="bl-card-tag">{dbPost.date}</span>
          {isAdmin && (
            <Button
              $pill
              data-active={dbPost.published ? undefined : "true"}
              onClick={handleTogglePublish}
              style={{ marginLeft: "var(--space-3)" }}
            >
              {dbPost.published ? "Unpublish" : "Publish"}
            </Button>
          )}
        </div>
        <div className="bl-section bl-markdown">
          <ReactMarkdown remarkPlugins={[remarkGfm]}>{dbPost.content}</ReactMarkdown>
        </div>
      </div>
    </PageLayout>
  );
};

export default BlogPost;
