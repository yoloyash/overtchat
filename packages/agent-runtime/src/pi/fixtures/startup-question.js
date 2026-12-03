export default function (pi) {
  pi.on("session_start", async (_event, ctx) => {
    await ctx.ui.select("Pick one at startup", ["a", "b"]);
  });
}
