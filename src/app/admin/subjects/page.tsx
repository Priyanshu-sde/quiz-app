import { listSubjectsWithCounts } from "@/server/services/subject.service";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { SubjectForm } from "@/components/admin/subject-form";
import {
  GenerateQuestionsForm,
  GenerateTopicsButton,
  ScanTopicsButton,
} from "@/components/admin/admin-actions";

export const dynamic = "force-dynamic";

export default async function SubjectsPage() {
  const subjects = await listSubjectsWithCounts();

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Create subject</CardTitle>
          <CardDescription>
            Admin defines subjects manually. After adding, run topic discovery to let
            the AI enumerate interview topics.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <SubjectForm />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Generate questions</CardTitle>
          <CardDescription>
            Global generation distributes by topic frequency; subject mode prioritises
            high-frequency, low-coverage topics.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <GenerateQuestionsForm subjects={subjects.map((s) => ({ id: s.id, name: s.name }))} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Reorganize taxonomy</CardTitle>
          <CardDescription>
            AI scans topics for misplacements, duplicates, and gaps, then proposes
            moves, merges, and additions for you to review on the Topics page.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ScanTopicsButton scope="GLOBAL" label="Scan all subjects" />
        </CardContent>
      </Card>

      <div className="grid gap-3 sm:grid-cols-2">
        {subjects.map((s) => (
          <Card key={s.id}>
            <CardContent className="flex items-center justify-between p-5">
              <div>
                <p className="font-display text-lg font-semibold">{s.name}</p>
                <div className="mt-1 flex gap-2">
                  <Badge variant="muted">{s._count.topics} topics</Badge>
                  <Badge variant="muted">{s._count.questions} questions</Badge>
                </div>
              </div>
              <div className="flex flex-col gap-2">
                <GenerateTopicsButton subjectId={s.id} />
                <ScanTopicsButton scope="SUBJECT" subjectId={s.id} label="Scan & reorganize" />
              </div>
            </CardContent>
          </Card>
        ))}
        {subjects.length === 0 && (
          <p className="text-sm text-muted-foreground">No subjects yet — add one above.</p>
        )}
      </div>
    </div>
  );
}
