import { ImageResponse } from "next/og";
import { getPost, getPosts, displayDate } from "@/lib/blog";

export const alt = "Engineering note by Shyam Rathore";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export function generateStaticParams() {
  return getPosts().map(({ slug }) => ({ slug }));
}

function clip(text: string, max: number) {
  if (text.length <= max) return text;
  return text.slice(0, text.lastIndexOf(" ", max)).replace(/[,:;]$/, "") + "…";
}

export default async function Image({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const post = getPost(slug);
  const title = post?.title ?? "Field notes";
  const titleSize = title.length > 60 ? 58 : title.length > 40 ? 66 : 76;
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "64px 72px",
          background:
            "linear-gradient(160deg, #eaf1fb 0%, #f7f9fc 55%, #ffffff 100%)",
          color: "#252c34",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            fontSize: 24,
            color: "#5e6875",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            <div
              style={{
                display: "flex",
                background: "#2d5195",
                color: "#ffffff",
                padding: "6px 16px",
                borderRadius: 999,
                fontSize: 22,
              }}
            >
              {post?.category ?? "Notes"}
            </div>
            {post ? (
              <span>
                {displayDate(post.date)} · {post.minutes} min read
              </span>
            ) : null}
          </div>
          <span>shyam.codes</span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
          <div
            style={{
              display: "flex",
              fontSize: titleSize,
              fontWeight: 700,
              lineHeight: 1.08,
              letterSpacing: -1.5,
            }}
          >
            {title}
          </div>
          {post ? (
            <div
              style={{
                display: "flex",
                fontSize: 28,
                lineHeight: 1.4,
                color: "#5e6875",
              }}
            >
              {clip(post.description, 150)}
            </div>
          ) : null}
        </div>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            borderTop: "2px solid #dfe5ee",
            paddingTop: 24,
            fontSize: 26,
          }}
        >
          By Shyam Rathore
        </div>
      </div>
    ),
    { ...size },
  );
}
