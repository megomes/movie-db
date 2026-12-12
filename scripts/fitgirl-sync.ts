/**
 * Sincroniza o catálogo do FitGirl Repacks para o banco (tabela `fitgirl_repacks`) e atualiza o de/para
 * de todos os jogos ativos em `items` (confirmando se existem ou não na base da FitGirl).
 *
 *   npm run sync:fitgirl                    -> incremental (ou carga completa se a tabela estiver vazia) + de/para
 *   npm run sync:fitgirl -- --full          -> baixa todo o catálogo (~75 páginas) + de/para
 *   npm run sync:fitgirl -- --reconcile     -> só refaz o de/para em `items` usando a base local
 *   npm run sync:fitgirl -- --mark-new      -> destaca (`fitgirl_new = true`) jogos que acabaram de aparecer lá
 *   npm run sync:fitgirl -- --dry           -> simula sem gravar no banco
 */
import { reconcileItemsWithFitgirl, syncFitgirlCatalog } from "../lib/sources/fitgirl";

const FULL = process.argv.includes("--full");
const RECONCILE_ONLY = process.argv.includes("--reconcile");
const MARK_NEW = process.argv.includes("--mark-new");
const DRY = process.argv.includes("--dry");

async function main() {
  if (!RECONCILE_ONLY) {
    console.log(FULL ? "Baixando catálogo completo do FitGirl Repacks..." : "Sincronizando novidades do FitGirl Repacks...");
    const res = await syncFitgirlCatalog({
      full: FULL,
      dry: DRY,
      onProgress: ({ page, totalPages, fetched }) => {
        if (page === 1 || page % 10 === 0 || page === totalPages) {
          console.log(`  página ${page}/${totalPages} (${fetched} repacks)`);
        }
      },
    });
    console.log(`Catálogo (${res.mode}): ${res.synced} repacks em ${res.pages} página(s)${DRY ? " [dry]" : ""}.`);
  }

  const rec = await reconcileItemsWithFitgirl({ markNew: MARK_NEW, dry: DRY });
  console.log(`De/para: ${rec.matched}/${rec.checked} jogos do backlog encontrados na FitGirl${DRY ? " [dry]" : ""}.`);
  if (rec.newlyAvailable.length) {
    console.log(`Novos lançamentos na FitGirl (${rec.newlyAvailable.length}):`);
    for (const { item, repack } of rec.newlyAvailable) {
      console.log(`  - ${item.title} -> ${repack.title} (${repack.url})`);
    }
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
