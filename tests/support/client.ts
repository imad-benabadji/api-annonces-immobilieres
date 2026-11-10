// Fabrique de clients SDK + helpers pour lire le code HTTP d'un appel.
import { inject } from "vitest";
import {
  AnnoncesApi,
  AuthentificationApi,
  Configuration,
  PublicationApi,
  QuestionsApi,
  ResponseError,
  type ApiResponse,
} from "../../sdk";
import { MOT_DE_PASSE } from "./donnees";

export function client(jeton?: string) {
  const configuration = new Configuration({ basePath: inject("baseUrl"), accessToken: jeton });
  return {
    auth: new AuthentificationApi(configuration),
    annonces: new AnnoncesApi(configuration),
    publication: new PublicationApi(configuration),
    questions: new QuestionsApi(configuration),
  };
}

export async function connecter(email: string) {
  const { accessToken } = await client().auth.connexion({ connexion: { email, password: MOT_DE_PASSE } });
  return client(accessToken);
}

// Le SDK lève une ResponseError pour tout code hors 2xx : on récupère le code
// HTTP dans les deux cas, pour écrire expect(await statut(...)).toBe(404).
export async function statut(appel: Promise<ApiResponse<unknown>>): Promise<number> {
  try {
    return (await appel).raw.status;
  } catch (e) {
    if (e instanceof ResponseError) return e.response.status;
    throw e;
  }
}

// Corps d'erreur au format unique de l'API
export async function erreur(appel: Promise<unknown>) {
  try {
    await appel;
  } catch (e) {
    if (e instanceof ResponseError) {
      return { status: e.response.status, ...(await e.response.json()) } as {
        status: number;
        error: { code: string; message: string; details?: { field: string; message: string }[] };
      };
    }
    throw e;
  }
  throw new Error("L'appel aurait dû échouer");
}
