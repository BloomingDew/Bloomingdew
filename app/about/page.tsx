import AboutClient from './AboutClient';
import { pageMetadata } from '../../lib/seo';
import { getAboutImageUrl } from '../api/about-image/data';

export const metadata = pageMetadata({
  title: 'About',
  description: "The story behind Bloomingdew — a Lagos studio making clothing by hand, one piece at a time, for women who want something with intention behind it.",
  path: '/about',
});

export const revalidate = 300;

export default async function Page() {
  // Fail soft: without the portrait the page shows its neutral frame.
  const aboutImage = await getAboutImageUrl().catch(() => null);
  return <AboutClient aboutImage={aboutImage} />;
}
