export default function handler(_request, response) {
  response.status(200).json({ ok: true, service: "quest-forge-beginner", version: "4.0.0", time: new Date().toISOString() });
}
