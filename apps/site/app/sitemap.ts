import type { MetadataRoute } from "next";
import { absoluteSiteUrl } from "@/lib/site";

export const dynamic = "force-static";

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    {
      url: absoluteSiteUrl("/"),
      changeFrequency: "weekly",
      priority: 1,
    },
    {
      url: absoluteSiteUrl("/setup/"),
      changeFrequency: "monthly",
      priority: 0.9,
    },
    {
      url: absoluteSiteUrl("/downloads/"),
      changeFrequency: "weekly",
      priority: 0.9,
    },
    {
      url: absoluteSiteUrl("/compare/"),
      changeFrequency: "monthly",
      priority: 0.9,
    },
    {
      url: absoluteSiteUrl("/releases/"),
      changeFrequency: "weekly",
      priority: 0.8,
    },
    {
      url: absoluteSiteUrl("/privacy/"),
      changeFrequency: "yearly",
      priority: 0.3,
    },
    {
      url: absoluteSiteUrl("/terms/"),
      changeFrequency: "yearly",
      priority: 0.3,
    },
  ];
}
