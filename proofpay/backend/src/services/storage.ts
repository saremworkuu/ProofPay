export async function saveReportArtifact(
  reportId: string,
  payload: Record<string, unknown>
): Promise<string> {
  // Replace with object storage (GCS / S3) upload when storing large test logs.
  void payload;
  return `reports/${reportId}.json`;
}
