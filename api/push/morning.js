import { sendScheduledPush } from "../../server-push.js";
export default function handler(request, response) {
  return sendScheduledPush(request, response, "morning");
}
