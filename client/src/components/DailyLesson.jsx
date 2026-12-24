import { useState } from "react";
import ConceptSheet from "./ConceptSheet";
import Fila from "./Fila";
import { CONCEPTS, pickLesson } from "../data/wineConcepts";
import { tapHaptic } from "../utils/haptics";

/** El concepto del día: la primera fila de "Aprender". Se lee en una hoja, sin salir de la app. */
export default function DailyLesson({ stats, seed = 0 }) {
  const [abierta, setAbierta] = useState(false);

  const id = pickLesson({ stats, seed });
  const concepto = CONCEPTS[id];
  if (!concepto) return null;

  return (
    <>
      <Fila
        titulo={concepto.title}
        sub="Concepto del día"
        aria-haspopup="dialog"
        onClick={() => {
          tapHaptic();
          setAbierta(true);
        }}
      />
      {abierta && <ConceptSheet id={id} onClose={() => setAbierta(false)} />}
    </>
  );
}
