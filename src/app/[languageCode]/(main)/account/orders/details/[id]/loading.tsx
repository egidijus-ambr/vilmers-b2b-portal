import PageContent from "@modules/common/components/page-content"

export default function Loading() {
  return (
    <PageContent className="flex items-center justify-center">
      <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-dark-blue" />
    </PageContent>
  )
}
