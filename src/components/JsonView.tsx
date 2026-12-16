export default function JsonView({ value }: { value: unknown }) {
  return <pre className="bg-muted rounded-md p-3 text-xs overflow-auto">{JSON.stringify(value, null, 2)}</pre>
}
