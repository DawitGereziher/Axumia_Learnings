import CourseAnalyticsView from '@/components/instructor/CourseAnalyticsView';

export default async function CourseAnalyticsPage({ params }: { params: Promise<{ courseId: string }> }) {
  const { courseId } = await params;
  return <CourseAnalyticsView courseId={courseId} />;
}
