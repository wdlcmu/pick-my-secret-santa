"use strict";
/* SPEC-SS-SHAPE-PARITY-01 (Nov 9, 2026): the complete draw, living ON
   each generator-variant page, so a visitor who lands on a variant
   never has to travel to the homepage to start. This module is a
   faithful port of the homepage draw's core protocol (site/app.js
   doDraw + mintShortLinks), minus the homepage-only surfaces
   (sample draw, guide, saved-draw section):
   - the assignment comes from SS_CORE.drawGroup (same sampler);
   - each private link is an SS_CORE.makeToken payload of the frozen
     shape {v,g,b,you,got,pi} — the reveal page resolves it exactly
     like a homepage draw, and gift pick ids ride in the link;
   - the on-device record is the same ss_draw_v1 shape the homepage
     saves, so a draw made here shows up in the homepage's saved-draw
     and manage surfaces on a return visit;
   - short links mint through the same /api/links + /api/groups
     worker calls, with the same long-link fallback (long links are
     copy-only here, never printed as text);
   - analytics fire the same event names with the same prop shapes
     (tool_start, tool_complete, draw_created, draw_links_minted,
     share_intent) through the page's own fleetTrack.
   Spanish pages (data-lang="es") run the same flow in Spanish and
   stamp lang:"es" on the record, exactly like a homepage draw made
   in Spanish (SPEC-SS-AMIGO-01). Portuguese pages (data-lang="pt")
   do the same in PT-BR with lang:"pt" (SPEC-SS-AMIGO-PT-01).
   Free-text budget parity (SPEC-SS-BUDGETFREE-01, Task M, Nov 13,
   2026): the homepage's "Other amount" chip + text field ride this
   form too, in each page's language — the typed text (cleaned with
   the same hygiene as app.js, capped at 30 chars) rides the draw
   as `bf` on the token, the on-device record and the group record,
   the band resolves from the typed amount (SPEC-SS-FREEBAND-01,
   Nov 22, 2026; the middle band remains the no-number fallback),
   and every display below prefers `bf` over the band label,
   verbatim. */
(function () {
  var mount = document.querySelector("[data-vdraw]");
  if (!mount) return;
  var DL = mount.getAttribute("data-lang");
  var LANG = DL === "es" ? "es" : DL === "pt" ? "pt" : "en";
  var ES = LANG === "es";
  var PT = LANG === "pt";

  var BANDS = [
    { id: "u25", label: "Under $25" },
    { id: "m2550", label: "$25-$50" },
    { id: "m50100", label: "$50-$100" },
    { id: "m100", label: "$100+" }
  ];
  var INTERESTS = PT ? [
    ["", "Do que ela gosta (opcional)"], ["surprise", "Me surpreenda"],
    ["cooking", "Cozinha"], ["tech", "Tecnologia"], ["outdoors", "Ar livre"],
    ["games", "Jogos"], ["fitness", "Exercícios"], ["travel", "Viagens"],
    ["cozy", "Coisas aconchegantes"], ["books", "Livros"], ["science", "Ciência"],
    ["music", "Música"], ["gardening", "Jardinagem"]
  ] : ES ? [
    ["", "Lo que le gusta (opcional)"], ["surprise", "Sorpréndeme"],
    ["cooking", "Cocina"], ["tech", "Tecnología"], ["outdoors", "Aire libre"],
    ["games", "Juegos"], ["fitness", "Ejercicio"], ["travel", "Viajes"],
    ["cozy", "Cosas acogedoras"], ["books", "Libros"], ["science", "Ciencia"],
    ["music", "Música"], ["gardening", "Jardinería"]
  ] : [
    ["", "What they like (optional)"], ["surprise", "Surprise me"],
    ["cooking", "Cooking"], ["tech", "Tech"], ["outdoors", "Outdoors"],
    ["games", "Games"], ["fitness", "Fitness"], ["travel", "Travel"],
    ["cozy", "Cozy things"], ["books", "Books"], ["science", "Science"],
    ["music", "Music"], ["gardening", "Gardening"]
  ];
  /* Share-sheet title (Nov 30, 2026): the packs' short brand —
     the same values the main app's messages.share_sheet_title
     carries. NEVER document.title: that is the page's SEO title,
     and share targets prepend it to the message, so recipients
     were receiving the SEO title as the invite's first line. */
  var SHARE_TITLE = (PT || ES) ? "Amigo secreto" : "Pick My Secret Santa";
  var S = PT ? {
    heading: "Faça o sorteio aqui",
    sub: "Escreva os nomes, sorteie e envie a cada pessoa o link privado dela.",
    groupLabel: "Nome do grupo (opcional)",
    groupPh: "Ex.: Escritório 2026",
    groupShuffleAria: "Gerar outro nome de grupo",
    groupHint: "O nome da sua família, equipe ou empresa — ou fique com o divertido que escolhemos.",
    meBtn: "Sou eu",
    dupeFlag: function (n) { return "Duas pessoas se chamam " + n + ". Adicione uma inicial do sobrenome para que os links privados não se confundam."; },
    yoursMark: "Este é o seu link",
    sealedFor: function (n) { return "Selado — só " + n + " pode abrir"; },
    sealedYours: "Selado — só você pode abrir",
    budgetLabel: "Valor do presente",
    budgetFree: "Outro valor",
    budgetFreeLabel: "Seu valor, nas suas palavras",
    budgetFreePh: "20€, R$ 50, o que você quiser",
    whoLabel: "Quem vai participar? (de 3 a 200 pessoas)",
    namePh: "Nome",
    addPerson: "+ Adicionar uma pessoa",
    pairsSummary: "Pares que não devem sair juntos (opcional)",
    pairsHelp: "Só se duas pessoas não devem se presentear, como casais ou colegas de quarto.",
    pairAdd: "Adicionar",
    pairSep: " e ",
    pairSuffix: " não saem juntos",
    drawBtn: "Sortear os nomes",
    drawing: "Sorteando…",
    shuffling: "Misturando os nomes…",
    note: "Nosso servidor guarda cada nome e sua combinação para os links curtos, de um jeito que a gente consegue ler.",
    errFew: "Adicione pelo menos 3 nomes para sortear.",
    errDupe: "Duas pessoas têm o mesmo nome. Adicione uma inicial do sobrenome a cada uma, para que cada link privado funcione.",
    errDrawSmall: "Nenhum sorteio justo cumpre estas regras. Grupos pequenos são frágeis: cada pessoa só pode tirar alguns nomes e os pares bloqueiam demais. Remova um par ou adicione uma pessoa e sorteie de novo.",
    errDraw: "Nenhum sorteio justo cumpre estas regras. Remova um par ou dois e sorteie de novo.",
    doneH: "Seu sorteio está pronto",
    redrawNote: "Sorteio novo, links novos. Os anteriores continuam funcionando, então envie estes novos.",
    fallbackNote: "Estes são links longos: funcionam, mas este sorteio não tem página de gerenciamento nem acompanhamento de aberturas.",
    linkReady: "Link privado pronto",
    preparing: "Preparando seu link privado…",
    copied: "Copiado",
    copyFor: function (n) { return "Copiar a mensagem de " + n; },
    shareFor: function (n) { return "Compartilhar o link de " + n; },
    shareMsgFor: function (n) { return "Compartilhar a mensagem de " + n; },
    confirmSharedMsg: function (n) { return "Mensagem de " + n + " compartilhada — envie só para " + n + "."; },
    seeMyMatch: "Ver minha combinação",
    copyMyLink: "Copiar meu link",
    kitHead: "Seu sorteio está pronto. Envie a cada pessoa o link privado dela.",
    kitExplainer: "Envie a cada pessoa apenas o link dela — ele mostra a combinação dela.",
    confirmCopied: function (n) { return "Mensagem de " + n + " copiada — envie só para " + n + "."; },
    confirmShared: function (n) { return "Link de " + n + " compartilhado — envie só para " + n + "."; },
    confirmWhatsapp: function (n) { return "WhatsApp aberto com o link de " + n + " — envie só para " + n + "."; },
    confirmSms: function (n) { return "SMS aberto com o link de " + n + " — envie só para " + n + "."; },
    sharedOf: function (sent, total) { return sent + " de " + total + " links compartilhados deste aparelho."; },
    sharedMark: "Compartilhado deste aparelho \u2713",
    allHandedOff: "Todos os links compartilhados deste aparelho.",
    stillToSend: function (names) { return "Ainda por enviar: " + names + "."; },
    savedTitle: "Seu sorteio está salvo neste aparelho",
    savedKeep: "Continuar enviando os links",
    savedHide: "Ocultar",
    finalityBody: "Você já repartiu links para este grupo. Um sorteio novo dá a cada pessoa uma nova dupla, e os links anteriores continuam funcionando.",
    finalityKeep: "Continuar enviando os links do primeiro sorteio",
    finalityAgain: "Sortear novamente mesmo assim",
    shareToolPre: "Conhece outro grupo que faz amigo secreto? ",
    shareToolLink: "Compartilhe a ferramenta",
    guardLine: "Seu grupo não pode ver suas combinações até você enviar os links.",
    guardLater: "Vou enviar mais tarde",
    groupShare: "Compartilhar o anúncio para o grupo",
    groupConfirmCopied: "Mensagem do grupo copiada.",
    groupConfirmShared: "Mensagem do grupo compartilhada.",
    personMsg: function (g, b, url, name) { return g ? "Oi " + name + "! 🎅 Você entrou! — O amigo secreto de " + g + " já está valendo, valor " + b + ".\nAqui está seu link privado: " + url + "\nToque para descobrir quem você tirou e adicione do que você gosta, para o seu amigo secreto ter ideias de presente para você. Leva só alguns segundos — não precisa de conta nem e-mail. Ele mostra só a sua combinação. Guarde só para você: quem tiver o link pode abrir." : "Oi " + name + "! 🎅 Você entrou! — O amigo secreto já está valendo, valor " + b + ".\nAqui está seu link privado: " + url + "\nToque para descobrir quem você tirou e adicione do que você gosta, para o seu amigo secreto ter ideias de presente para você. Leva só alguns segundos — não precisa de conta nem e-mail. Ele mostra só a sua combinação. Guarde só para você: quem tiver o link pode abrir."; },
    groupMsg: "Copiar o anúncio para o grupo",
    manageLabel: "Seu link de organizador: salve para ver quem já abriu o dele e reenviar links",
    manageCopy: "Copiar link de organizador",
    manageOpen: "Abrir a página de administração",
    again: "Começar de novo",
    draftSaved: "Rascunho salvo neste aparelho",
    draftClear: "Começar do zero",
    draftCleared: "Rascunho apagado",
    draftUndo: "Desfazer",
    pasteList: "Colar uma lista de nomes",
    pastePh: "Cole os nomes aqui, um por linha ou separados por vírgulas",
    pasteAdd: "Adicionar estes nomes",
    pasteCancel: "Cancelar",
    pasteNote: function (added, dupes, capped) {
      var parts = [];
      if (added) parts.push(added === 1 ? "1 nome adicionado" : added + " nomes adicionados");
      if (dupes) parts.push(dupes === 1 ? "1 duplicado ignorado" : dupes + " duplicados ignorados");
      if (capped) parts.push(capped === 1 ? "1 não coube (máximo de 200 pessoas)" : capped + " não couberam (máximo de 200 pessoas)");
      return parts.length ? parts.join(" · ") + "." : "Nenhum nome encontrado nesse texto.";
    },
    groupMsgHead: function (g, b) { return g ? "🎅 O amigo secreto de " + g + " já está valendo! Os nomes já foram sorteados, valor " + b + "." : "🎅 O amigo secreto já está valendo! Os nomes já foram sorteados, valor " + b + "."; },
    groupMsgTail: " Fiquem de olho nas mensagens: vou enviar a cada um seu próprio link privado. Quando o seu chegar, toque nele para ver sua combinação: leva só alguns segundos e não precisa de conta nem e-mail. Guarde só para você: ele mostra só a sua combinação.",
    slipsTitle: "Vai entregar pessoalmente?",
    slipsLine: "Imprima um bilhete dobrado por pessoa. Cada bilhete mostra um nome por fora e esconde a combinação dentro da dobra.",
    slipsBtn: "Imprimir bilhetes",
    slipsInstr: "Imprima, corte nas linhas tracejadas e dobre cada bilhete na linha pontilhada para o nome ficar para fora. Entregue a cada pessoa o bilhete com o nome dela. Não desdobre o de mais ninguém.",
    slipsWarn: "Esta folha mostra todas as combinações. Se você está no sorteio, imprimir estraga a surpresa para você. Envie os links privados em vez disso.",
    slipsPrint: "Imprimir agora",
    slipsBack: "Voltar aos resultados",
    slipsDup: function (n) { return "Duas pessoas se chamam " + n + ". Os bilhetes delas são iguais por fora; entregue com cuidado ou adicione uma inicial do sobrenome no sorteio."; },
    slipsHead: "Bilhetes de amigo secreto: corte nas linhas tracejadas, dobre na linha pontilhada, com o nome para fora. pickmysecretsanta.com",
    slipsFoot: "Todas as combinações estão nesta folha. Mantenha-a dobrada e entregue cada bilhete à pessoa nomeada nele.",
    slipsFold: "dobre aqui",
    slipsGame: "Amigo secreto",
    slipsBudget: function (b) { return "Valor " + b; },
    slipsOutNote: "Sua combinação está dentro. Desdobre em particular.",
    slipsLead: function (n) { return n + ", sua combinação é"; },
    slipsGift: function (m) { return "Ideias de presente para " + m + ":"; },
    slipsKeep: "Guarde este bilhete para você. Quem o desdobrar verá sua combinação."
  } : ES ? {
    heading: "Haz el sorteo aquí",
    sub: "Escribe los nombres, sortea y envía a cada persona su enlace privado.",
    groupLabel: "Nombre del grupo (opcional)",
    groupPh: "Ej.: Oficina 2026",
    groupShuffleAria: "Generar otro nombre de grupo",
    groupHint: "El nombre de tu familia, equipo o empresa — o quédate con el divertido que elegimos.",
    meBtn: "Soy yo",
    dupeFlag: function (n) { return "Dos personas se llaman " + n + ". Agrega una inicial del apellido para que sus enlaces privados no se confundan."; },
    yoursMark: "Este es tu enlace",
    sealedFor: function (n) { return "Sellado — solo " + n + " puede abrirlo"; },
    sealedYours: "Sellado — solo tú puedes abrirlo",
    budgetLabel: "Presupuesto del regalo",
    budgetFree: "Otro monto",
    budgetFreeLabel: "Tu presupuesto, en tus palabras",
    budgetFreePh: "20€, $30, lo que quieras",
    whoLabel: "¿Quiénes participan? (de 3 a 200 personas)",
    namePh: "Nombre",
    addPerson: "+ Agregar una persona",
    pairsSummary: "Parejas que no deben salir juntas (opcional)",
    pairsHelp: "Solo si dos personas no deben regalarse entre sí, como parejas o compañeros de piso.",
    pairAdd: "Agregar",
    pairSep: " y ",
    pairSuffix: " no salen juntos",
    drawBtn: "Sortear los nombres",
    drawing: "Sorteando…",
    shuffling: "Mezclando los nombres…",
    note: "Nuestro servidor guarda cada nombre y su asignación para los enlaces cortos, de una forma que podemos leer.",
    errFew: "Agrega al menos 3 nombres para sortear.",
    errDupe: "Dos personas comparten el mismo nombre. Agrega una inicial a cada una para que cada enlace privado funcione.",
    errDrawSmall: "Ningún sorteo justo cumple estas reglas. Los grupos pequeños son frágiles: cada persona solo puede sacar algunos nombres y las parejas bloquean demasiados. Quita una pareja o agrega una persona y sortea de nuevo.",
    errDraw: "Ningún sorteo justo cumple estas reglas. Quita una pareja o dos y sortea de nuevo.",
    doneH: "Tu sorteo está listo",
    redrawNote: "Sorteo nuevo, enlaces nuevos. Los anteriores siguen funcionando, así que envía estos nuevos.",
    fallbackNote: "Estos son enlaces largos: funcionan, pero este sorteo no tiene página de gestión ni seguimiento de aperturas.",
    linkReady: "Enlace privado listo",
    preparing: "Preparando tu enlace privado…",
    copied: "Copiado",
    copyFor: function (n) { return "Copiar el mensaje de " + n; },
    shareFor: function (n) { return "Compartir el enlace de " + n; },
    shareMsgFor: function (n) { return "Compartir el mensaje de " + n; },
    confirmSharedMsg: function (n) { return "Mensaje de " + n + " compartido — envíalo solo a " + n + "."; },
    seeMyMatch: "Ver mi asignación",
    copyMyLink: "Copiar mi enlace",
    kitHead: "Tu sorteo está listo. Envía a cada persona su enlace privado de asignación.",
    kitExplainer: "Envía a cada persona solo su propio enlace — le muestra su asignación.",
    confirmCopied: function (n) { return "Mensaje de " + n + " copiado — envíalo solo a " + n + "."; },
    confirmShared: function (n) { return "Enlace de " + n + " compartido — envíalo solo a " + n + "."; },
    confirmWhatsapp: function (n) { return "WhatsApp abierto con el enlace de " + n + " — envíalo solo a " + n + "."; },
    confirmSms: function (n) { return "SMS abierto con el enlace de " + n + " — envíalo solo a " + n + "."; },
    sharedOf: function (sent, total) { return sent + " de " + total + " enlaces compartidos desde este dispositivo."; },
    sharedMark: "Compartido desde este dispositivo \u2713",
    allHandedOff: "Todos los enlaces compartidos desde este dispositivo.",
    stillToSend: function (names) { return "Aún por enviar: " + names + "."; },
    savedTitle: "Tu sorteo está guardado en este dispositivo",
    savedKeep: "Seguir enviando enlaces",
    savedHide: "Ocultar",
    finalityBody: "Ya repartiste enlaces para este grupo. Un sorteo nuevo le da a cada persona una pareja nueva, y los enlaces anteriores siguen funcionando.",
    finalityKeep: "Seguir enviando los enlaces del primer sorteo",
    finalityAgain: "Sortear de nuevo de todos modos",
    shareToolPre: "¿Conoces otro grupo que haga el amigo secreto? ",
    shareToolLink: "Comparte la herramienta",
    guardLine: "Tu grupo no puede ver a quién le tocó hasta que les envíes sus enlaces.",
    guardLater: "Los enviaré más tarde",
    groupShare: "Compartir el anuncio para el grupo",
    groupConfirmCopied: "Mensaje del grupo copiado.",
    groupConfirmShared: "Mensaje del grupo compartido.",
    personMsg: function (g, b, url, name) { return g ? "Hola " + name + "! 🎅 ¡Ya estás dentro! — El amigo secreto de " + g + " ya está en marcha, presupuesto " + b + ".\nAquí tienes tu enlace privado: " + url + "\nTócalo para descubrir a quién te tocó y agrega lo que te gusta, para que tu amigo secreto tenga ideas de regalo para ti. Toma unos segundos — no necesitas cuenta ni correo. Solo muestra tu asignación. Guárdalo para ti: quien tenga el enlace puede abrirlo." : "Hola " + name + "! 🎅 ¡Ya estás dentro! — El amigo secreto ya está en marcha, presupuesto " + b + ".\nAquí tienes tu enlace privado: " + url + "\nTócalo para descubrir a quién te tocó y agrega lo que te gusta, para que tu amigo secreto tenga ideas de regalo para ti. Toma unos segundos — no necesitas cuenta ni correo. Solo muestra tu asignación. Guárdalo para ti: quien tenga el enlace puede abrirlo."; },
    groupMsg: "Copiar el anuncio para el grupo",
    manageLabel: "Tu enlace de organizador: guárdalo para ver quién abrió el suyo y reenviar enlaces",
    manageCopy: "Copiar enlace de organizador",
    manageOpen: "Abrir la página de gestión",
    again: "Empezar de nuevo",
    draftSaved: "Borrador guardado en este dispositivo",
    draftClear: "Empezar de cero",
    draftCleared: "Borrador borrado",
    draftUndo: "Deshacer",
    pasteList: "Pegar una lista de nombres",
    pastePh: "Pega los nombres aquí, uno por línea o separados por comas",
    pasteAdd: "Agregar estos nombres",
    pasteCancel: "Cancelar",
    pasteNote: function (added, dupes, capped) {
      var parts = [];
      if (added) parts.push(added === 1 ? "1 nombre agregado" : added + " nombres agregados");
      if (dupes) parts.push(dupes === 1 ? "1 duplicado omitido" : dupes + " duplicados omitidos");
      if (capped) parts.push(capped === 1 ? "1 no cupo (máximo 200 personas)" : capped + " no cupieron (máximo 200 personas)");
      return parts.length ? parts.join(" · ") + "." : "No se encontraron nombres en ese texto.";
    },
    groupMsgHead: function (g, b) { return g ? "🎅 ¡El amigo secreto de " + g + " ya está en marcha! Los nombres ya están sorteados, presupuesto " + b + "." : "🎅 ¡El amigo secreto ya está en marcha! Los nombres ya están sorteados, presupuesto " + b + "."; },
    groupMsgTail: " Estén atentos a sus mensajes: le enviaré a cada uno su propio enlace privado. Cuando te llegue el tuyo, tócalo para ver tu asignación: toma unos segundos y no necesitas cuenta ni correo. Guárdalo para ti: solo muestra tu asignación.",
    slipsTitle: "¿Los entregas en persona?",
    slipsLine: "Imprime una papeleta doblada por persona. Cada papeleta muestra un nombre por fuera y esconde la asignación dentro del doblez.",
    slipsBtn: "Imprimir papeletas",
    slipsInstr: "Imprime, corta por las líneas discontinuas y dobla cada papeleta por la línea de puntos para que el nombre quede hacia fuera. Entrega a cada persona la papeleta con su nombre. No desdobles la de nadie más.",
    slipsWarn: "Esta hoja muestra todas las asignaciones. Si formas parte del sorteo, imprimirla te lo arruina. Envía mejor los enlaces privados.",
    slipsPrint: "Imprimir ahora",
    slipsBack: "Volver a los resultados",
    slipsDup: function (n) { return "Dos personas se llaman " + n + ". Sus papeletas se ven iguales por fuera; entrégalas con cuidado o agrega una inicial del apellido en el sorteo."; },
    slipsHead: "Papeletas de amigo secreto: corta por las líneas discontinuas, dobla por la línea de puntos, con el nombre hacia fuera. pickmysecretsanta.com",
    slipsFoot: "Todas las asignaciones están en esta hoja. Mantenla doblada y entrega cada papeleta a la persona nombrada en ella.",
    slipsFold: "dobla aquí",
    slipsGame: "Amigo secreto",
    slipsBudget: function (b) { return "Presupuesto " + b; },
    slipsOutNote: "Tu asignación está dentro. Desdóblala en privado.",
    slipsLead: function (n) { return n + ", tu asignación es"; },
    slipsGift: function (m) { return "Ideas de regalos para " + m + ":"; },
    slipsKeep: "Guarda esta papeleta para ti. Quien la desdoble verá tu asignación."
  } : {
    heading: "Start your draw here",
    sub: "Add the names, draw, and send each person their private link.",
    groupLabel: "Group name (optional)",
    groupPh: "e.g. Office party 2026",
    groupShuffleAria: "Shuffle a new group name",
    groupHint: "Your family, team, or company name — or keep the fun one we picked.",
    meBtn: "That's me",
    dupeFlag: function (n) { return "Two people are named " + n + " \u2014 add a last initial so their private links don't get mixed up."; },
    yoursMark: "This is yours",
    sealedFor: function (n) { return "Sealed — only " + n + " can open it"; },
    sealedYours: "Sealed — only you can open it",
    budgetLabel: "Gift budget",
    budgetFree: "Other amount",
    budgetFreeLabel: "Your budget, in your words",
    budgetFreePh: "20€, $30, up to you",
    whoLabel: "Who is in? (3 to 200 people)",
    namePh: "Name",
    addPerson: "+ Add a person",
    pairsSummary: "Pairs to keep apart (optional)",
    pairsHelp: "Only if two people must not draw each other, like partners or roommates.",
    pairAdd: "Add pair",
    pairSep: " & ",
    pairSuffix: " stay apart",
    drawBtn: "Draw the names",
    drawing: "Drawing…",
    shuffling: "Shuffling the names…",
    note: "Names and matches are stored on our server for the short links, in a form we can read.",
    errFew: "Add at least 3 names to draw.",
    errDupe: "Two people share a name. Add a last initial to each, so every private link works.",
    errDrawSmall: "No fair draw fits these rules. Small groups are fragile: each person has only a few names they could draw, and the keep-apart pairs block too many of them. Remove a keep-apart pair, or add a person, then draw again.",
    errDraw: "No fair draw fits these rules. Remove a keep-apart pair or two, then draw again.",
    doneH: "Your draw is done",
    redrawNote: "New draw, new links. The old ones still work, so send these new ones.",
    fallbackNote: "These are long links: they work, but this draw has no manage page and no opened tracking.",
    linkReady: "Private link ready",
    preparing: "Preparing your private link…",
    copied: "Copied",
    copyFor: function (n) { return "Copy " + n + "\u2019s message"; },
    shareFor: function (n) { return "Share " + n + "\u2019s link"; },
    shareMsgFor: function (n) { return "Share " + n + "\u2019s message"; },
    confirmSharedMsg: function (n) { return "Shared " + n + "\u2019s message \u2014 send it only to " + n + "."; },
    seeMyMatch: "See my match",
    copyMyLink: "Copy my link",
    kitHead: "Your draw is ready. Send each person their private match link.",
    kitExplainer: "Send each person only their own link — it shows them their match.",
    confirmCopied: function (n) { return "Copied " + n + "\u2019s message — send it only to " + n + "."; },
    confirmShared: function (n) { return "Shared " + n + "\u2019s link — send it only to " + n + "."; },
    confirmWhatsapp: function (n) { return "WhatsApp opened with " + n + "\u2019s link — send it only to " + n + "."; },
    confirmSms: function (n) { return "SMS opened with " + n + "\u2019s link — send it only to " + n + "."; },
    sharedOf: function (sent, total) { return sent + " of " + total + " links shared from this device."; },
    sharedMark: "Shared from this device \u2713",
    allHandedOff: "All links handed off.",
    stillToSend: function (names) { return "Still to send: " + names + "."; },
    savedTitle: "Your draw is saved on this device",
    savedKeep: "Keep sending links",
    savedHide: "Hide",
    finalityBody: "You already handed out links for this group. A new draw gives everyone new matches, and the old links still work.",
    finalityKeep: "Keep sending the first draw's links",
    finalityAgain: "Draw again anyway",
    shareToolPre: "Know another group doing Secret Santa? ",
    shareToolLink: "Share the tool",
    guardLine: "Your group can't see their matches until you send their links.",
    guardLater: "I'll send them later",
    groupShare: "Share the group announcement",
    groupConfirmCopied: "Copied the group message.",
    groupConfirmShared: "Shared the group message.",
    personMsg: function (g, b, url, name) { return g ? "Hi " + name + "! 🎅 You're in — " + g + " Secret Santa is on, budget " + b + ".\nHere's your private link: " + url + "\nTap it to reveal who you got, and add what you're into so your Santa gets gift ideas for you. It takes seconds — no account or email needed. It shows only your match. Keep it to yourself: anyone with the link can open it." : "Hi " + name + "! 🎅 You're in — Secret Santa is on, budget " + b + ".\nHere's your private link: " + url + "\nTap it to reveal who you got, and add what you're into so your Santa gets gift ideas for you. It takes seconds — no account or email needed. It shows only your match. Keep it to yourself: anyone with the link can open it."; },
    groupMsg: "Copy the group announcement",
    manageLabel: "Your organizer link — bookmark it to watch who has opened theirs and to resend links",
    manageCopy: "Copy organizer link",
    manageOpen: "Open the manage page",
    again: "Start over",
    draftSaved: "Draft saved on this device",
    draftClear: "Start fresh",
    draftCleared: "Draft cleared",
    draftUndo: "Undo",
    pasteList: "Paste a list of names",
    pastePh: "Paste the names here, one on each line or separated by commas",
    pasteAdd: "Add these names",
    pasteCancel: "Cancel",
    pasteNote: function (added, dupes, capped) {
      var parts = [];
      if (added) parts.push(added === 1 ? "1 name added" : added + " names added");
      if (dupes) parts.push(dupes === 1 ? "1 duplicate skipped" : dupes + " duplicates skipped");
      if (capped) parts.push(capped === 1 ? "1 did not fit (200 people max)" : capped + " did not fit (200 people max)");
      return parts.length ? parts.join(" · ") + "." : "No names found in that text.";
    },
    groupMsgHead: function (g, b) { return g ? "🎅 " + g + " Secret Santa is on! The names are drawn, budget " + b + "." : "🎅 Secret Santa is on! The names are drawn, budget " + b + "."; },
    groupMsgTail: " Watch your messages: I'll send each of you your own private link. When yours arrives, tap it to see your match \u2014 it takes seconds, and no account or email is needed. Keep it to yourself \u2014 it shows only your match.",
    slipsTitle: "Handing them out in person?",
    slipsLine: "Print one folded slip per person. Each slip shows a name on the outside and hides the match inside the fold.",
    slipsBtn: "Print slips",
    slipsInstr: "Print, cut on the dashed lines, and fold each slip on the dotted line so the name faces out. Hand each person the slip with their name on it. Don't unfold anyone else's.",
    slipsWarn: "This sheet shows every match. If you're in the draw, printing spoils it for you. Send the private links instead.",
    slipsPrint: "Print now",
    slipsBack: "Back to results",
    slipsDup: function (n) { return "Two people are called " + n + ". Their slips look the same on the outside; hand them out carefully or add a last initial in the draw."; },
    slipsHead: "Secret Santa slips: cut on the dashed lines, fold on the dotted line, name side out. pickmysecretsanta.com",
    slipsFoot: "Every match is on this sheet. Keep it folded, and hand each slip to the person named on it.",
    slipsFold: "fold here",
    slipsGame: "Secret Santa",
    slipsBudget: function (b) { return "Budget " + b; },
    slipsOutNote: "Your match is inside. Unfold in private.",
    slipsLead: function (n) { return n + ", your match is"; },
    slipsGift: function (m) { return "Gift ideas for " + m + ":"; },
    slipsKeep: "Keep this slip to yourself. Anyone who unfolds it sees your match."
  };

  /* SPEC-SS-GROUPNAME-01 (Nov 23, 2026): the group name field
     arrives prefilled with a generated name, and a shuffle
     button at the field's right end rolls another. Billy's
     flavor call: SHORT names — two or three words — with
     mischief in them, workplace-safe. The generator is a
     word-bank picker: fixed puns plus combinatorial patterns
     over the banks below, with an occasional year suffix.
     Never a network call, and nothing anywhere calls it AI.
     Each language keeps its own banks and its own jokes (the
     ES turrón, the PT panetone), not translations of the
     English ones. Combination space: EN 500+, ES 150+,
     PT 150+. A roll never repeats the name it replaces.
     Grammar guard: ES/PT combinatorial lists hold only
     masculine-plural nouns and matching adjective forms, so
     every combination agrees; the feminine entries (Renas)
     live in the fixed lists, fully formed.
     SPEC-SS-GROUPNAME-02 (Nov 23, 2026): the banks add FAMILY
     flavors (cousins, siblings, grandparents, in-laws, the
     family group chat) and OFFICE flavors (break room,
     watercooler, standup, Q4 — workplace-safe and kind, no
     jokes at a boss or a named role), interleaved in the same
     pool because the form cannot know the group type. A
     curated emoji set per language carries ONE matching emoji
     at the start of the name (penguin, reindeer, elf,
     snowman, coffee, paperclip...); the picker takes the
     emoji set about one time in three, so it stays a
     sprinkle. The emoji is part of the name string everywhere
     the name flows. Typed or edited names are never touched.
     SPEC-SS-GROUPNAME-03 (Nov 23, 2026, Billy: "shouldn't a
     penguin name get a penguin emoji?"): the pairing is now
     deterministic. A keyword map per language (GROUP_EMOJI_MATCH
     below) pairs a name's own theme with its emoji — reindeer,
     penguin, Santa, snowman, elf, cookie, sleigh, bell, gift —
     and every generated name carrying a mapped keyword leaves
     the picker with that emoji at its start, never plain by
     luck of the pool. Abstract puns with no natural counterpart
     stay plain; nothing is forced onto them. And the FIRST name
     a visitor sees always carries an emoji: the initial prefill
     (genGroupNameFirst) re-rolls the full pool until the name
     carries one, falling back to the curated emoji set, then
     to a plain name rather than a blank field. Shuffles keep
     rolling the full pool exactly as shipped. A muted hint line
     under the group field tells the organizer the name can be
     theirs — family, team or company — or the fun one we
     picked. */
  var GROUP_BANKS = PT ? {
    fixed: ["Operação Panetone", "Elfos em Fuga", "A Lista Sapeca", "Turma do Panetone",
      "Os Suspeitos do Noel", "Missão Amigo Oculto", "Sindicato dos Elfos", "Duendes Anônimos",
      "Escritório do Caos", "A Gangue do Trenó", "Rebeldes do Polo Norte", "Clube do Amigo Oculto",
      "Renas Doidas", "Bagunça Natalina", "Noel e Seus Cúmplices", "A Turma do Trenó",
      "Duendes do Caos", "Elfos da Bagunça",
      "Primos Sapecas", "O Conselho dos Primos", "Irmãos da Bagunça", "A Mesa da Família",
      "Grupo da Família", "O Clube dos Sogros", "A Turma da Vovó", "Família do Panetone",
      "Turma do Cafezinho", "Papo do Bebedouro", "Reunião Relâmpago", "Clube do Grampeador",
      "Coral do Fim de Ano", "Turma do Fechamento", "Os Colegas da Bagunça", "E-mails Sapecas"],
    emoji: ["🐧 Pinguins Doidos", "🦌 Renas Doidas", "🧝 Elfos em Fuga",
      "⛄ Bonecos de Neve Bagunceiros", "🎅 Os Suspeitos do Noel", "🍪 Turma do Biscoito",
      "🎄 Bagunça Natalina", "📱 Grupo da Família", "🏠 Primos Sapecas",
      "🎁 Família do Panetone", "☕ Turma do Cafezinho", "💧 Papo do Bebedouro",
      "💻 Reunião Relâmpago", "📎 Clube do Clipe", "🗓️ Turma do Fechamento",
      "📧 E-mails Sapecas",
      "🛷 A Gangue do Trenó", "🛷 A Turma do Trenó", "🎅 Noel e Seus Cúmplices",
      "🧝 Sindicato dos Elfos", "🧝 Duendes Anônimos"],
    adj: ["Doidos", "Sapecas", "Rebeldes", "Dorminhocos", "Barulhentos", "Misteriosos", "Bagunceiros"],
    noun: ["Duendes", "Elfos", "Pinguins", "Ajudantes", "Gnomos", "Bonecos de Neve",
      "Primos", "Irmãos", "Avós", "Sogros", "Colegas", "Times"],
    stem: [],
    chaos: ["do Caos", "da Bagunça", "da Zona"],
    crew: ["Turma dos", "Sindicato dos", "Clube dos", "Caos de", "Bagunça de"],
    theWord: "Os",
    poss: "", possNoun: [],
    patterns: ["fixed", "fixed", "adjNoun", "adjNoun", "adjNoun", "theAdjNoun", "theAdjNoun",
      "nounChaos", "nounChaos", "crewNoun", "crewNoun"]
  } : ES ? {
    fixed: ["Operación Turrón", "Duendes en Fuga", "La Lista Traviesa", "El Caos Navideño",
      "La Pandilla del Turrón", "Santa y los Sospechosos", "Elfos Descontrolados",
      "Misión Amigo Secreto", "El Sindicato de Elfos", "Duendes Anónimos",
      "La Oficina del Caos", "El Club del Calcetín", "Los Reyes del Lío",
      "Papá Noel y Cía.", "Renos Locos", "La Cuadrilla Navideña",
      "Los Duendes Glotones", "Travesuras Navideñas",
      "Primos Traviesos", "El Consejo de Primos", "Hermanos del Lío", "La Mesa Familiar",
      "El Grupo de la Familia", "El Club de los Suegros", "La Cuadrilla Familiar",
      "Abuelos Traviesos", "La Pausa del Café", "Charlas del Dispensador",
      "La Reunión Exprés", "El Club de la Grapadora", "Villancicos de Oficina",
      "El Equipo del Viernes", "Los Compañeros del Lío", "Correos Traviesos"],
    emoji: ["🐧 Pingüinos Traviesos", "🦌 Renos Locos", "🧝 Duendes en Fuga",
      "⛄ Muñecos de Nieve Traviesos", "🎅 Papá Noel y Cía.", "🍪 Galletas Traviesas",
      "🎄 Caos Navideño", "📱 El Grupo de la Familia", "🏠 Primos Traviesos",
      "🍪 Las Recetas de la Abuela", "☕ La Pausa del Café", "💧 Charlas del Dispensador",
      "💻 La Reunión Exprés", "📎 El Club del Clip", "🗓️ Villancicos de Oficina",
      "📧 Correos Traviesos",
      "🧝 Elfos Descontrolados", "🧝 Duendes Anónimos", "🧝 Los Duendes Glotones",
      "🎅 Santa y los Sospechosos", "🧦 El Club del Calcetín"],
    adj: ["Locos", "Traviesos", "Rebeldes", "Dormilones", "Glotones", "Ruidosos",
      "Despistados", "Misteriosos", "Alegres", "Festivos"],
    noun: ["Duendes", "Elfos", "Renos", "Pingüinos", "Ayudantes", "Turrones",
      "Primos", "Hermanos", "Abuelos", "Suegros", "Compañeros", "Equipos"],
    stem: [],
    chaos: [],
    crew: ["La Pandilla de", "El Sindicato de", "El Club de", "La Cuadrilla de",
      "Caos de", "Lío de", "La Oficina de"],
    theWord: "Los",
    poss: "", possNoun: [],
    patterns: ["fixed", "fixed", "adjNoun", "adjNoun", "adjNoun", "theAdjNoun", "theAdjNoun",
      "crewNoun", "crewNoun", "crewNoun"]
  } : {
    fixed: ["Reindeer Games", "Elf Chaos", "Santa's Suspects", "Mistletoe Mayhem",
      "Sleigh All Day", "Claus and Effect", "The Naughty List", "Jingle Squad",
      "Tinsel Trouble", "Yule Fools", "Ho Ho Homies", "Elf Surveillance",
      "Wrap Stars", "Feral Elves", "The Gifted Group", "Operation Mistletoe",
      "The Reindeer Union", "Santa's Accomplices", "North Pole Plotters", "The Cookie Crew",
      "Secret Santa Society", "The Jingle Bunch", "Gift Goblin Gang", "Santa's Little Rascals",
      "Cousin Chaos", "The Sibling Syndicate", "Grandma's Cookie Crew", "The In-Law League",
      "Family Group Chat", "The Cousin Council", "Sibling Shenanigans", "The Family Snack Committee",
      "Break Room Bandits", "Watercooler Wrappers", "The Standup Schemers", "Q4 Carolers",
      "The Paperclip Plotters", "Inbox Elves", "The Coffee Break Club", "The Snack Break Syndicate"],
    emoji: ["🐧 Penguin Chaos", "🦌 Reindeer Games", "🧝 Elf Surveillance",
      "⛄ Snowman Shenanigans", "🎅 Santa's Suspects", "🍪 Cookie Crew",
      "🎄 Tinsel Trouble", "📱 Family Group Chat", "🏠 Cousin Chaos",
      "🍪 Grandma's Cookie Crew", "☕ Break Room Bandits", "💧 Watercooler Wrappers",
      "💻 Standup Schemers", "📎 Paperclip Plotters", "🗓️ Q4 Carolers",
      "📧 Inbox Elves", "🎁 Gift Goblin Gang",
      "🧝 Elf Chaos", "🛷 Sleigh All Day", "🎅 Claus and Effect",
      "🔔 Jingle Squad", "⭐ Wrap Stars", "🦌 The Reindeer Union",
      "🎅 Santa's Accomplices", "🍪 The Cookie Crew", "🎅 Secret Santa Society",
      "🧝 Feral Elves"],
    adj: ["Feral", "Jolly", "Sneaky", "Rowdy", "Cheeky", "Sleepy", "Grumpy", "Frosty",
      "Sparkly", "Cozy", "Merry", "Rogue", "Dapper", "Hungry", "Jingly", "Turbo"],
    noun: ["Elves", "Reindeer", "Goblins", "Santas", "Penguins", "Snowmen", "Gifters",
      "Wrappers", "Carolers", "Plotters", "Schemers", "Rascals", "Scamps", "Bakers",
      "Helpers", "Accomplices", "Cousins", "Siblings", "In-Laws", "Coworkers", "Teammates"],
    stem: ["Elf", "Reindeer", "Tinsel", "Jingle", "Cookie", "Sleigh", "Santa", "Penguin",
      "Snowman", "Gingerbread", "Cousin", "Sibling", "Watercooler", "Paperclip",
      "Coffee", "Inbox", "Q4"],
    chaos: ["Chaos", "Mayhem", "Trouble", "Mischief", "Shenanigans", "Antics", "Club",
      "Squad", "Crew", "Gang", "Patrol", "Society", "Committee"],
    crew: [],
    theWord: "The",
    poss: "Santa's",
    possNoun: ["Suspects", "Accomplices", "Rascals", "Elves", "Helpers", "Plotters",
      "Bakers", "Wrappers"],
    patterns: ["fixed", "fixed", "adjNoun", "adjNoun", "adjNoun", "nounChaos", "nounChaos",
      "theNounChaos", "theNounChaos", "possNoun"]
  };
  /* SPEC-SS-GROUPNAME-03: the keyword → emoji map, one per
     language, in priority order — the first keyword found in a
     name wins, so "Inbox Elves" takes the 📧 its curated entry
     already carries, not the elves' 🧝. Only themes with an
     obvious counterpart are mapped; abstract puns stay plain. */
  var GROUP_EMOJI_MATCH = PT ? [
    ["Grampeador", "📎"], ["Clipe", "📎"], ["E-mail", "📧"], ["Bebedouro", "💧"],
    ["Reunião", "💻"], ["Cafezinho", "☕"], ["Café", "☕"], ["Renas", "🦌"],
    ["Pinguins", "🐧"], ["Bonecos de Neve", "⛄"], ["Elfos", "🧝"], ["Duendes", "🧝"],
    ["Biscoito", "🍪"], ["Trenó", "🛷"], ["Natalin", "🎄"], ["Noel", "🎅"]
  ] : ES ? [
    ["Grapadora", "📎"], ["Clip", "📎"], ["Correos", "📧"], ["Dispensador", "💧"],
    ["Reunión", "💻"], ["Café", "☕"], ["Renos", "🦌"], ["Pingüinos", "🐧"],
    ["Muñecos de Nieve", "⛄"], ["Duendes", "🧝"], ["Elfos", "🧝"], ["Galletas", "🍪"],
    ["Calcetín", "🧦"], ["Navideñ", "🎄"], ["Papá Noel", "🎅"], ["Santa", "🎅"]
  ] : [
    ["Paperclip", "📎"], ["Inbox", "📧"], ["Watercooler", "💧"], ["Standup", "💻"],
    ["Break Room", "☕"], ["Coffee", "☕"], ["Q4", "🗓️"], ["Reindeer", "🦌"],
    ["Penguin", "🐧"], ["Snowm", "⛄"], ["Elves", "🧝"], ["Elf", "🧝"],
    ["Cookie", "🍪"], ["Gingerbread", "🍪"], ["Sleigh", "🛷"], ["Jingl", "🔔"],
    ["Tinsel", "🎄"], ["Gift", "🎁"], ["Star", "⭐"], ["Snowflake", "❄️"],
    ["Claus", "🎅"], ["Santa", "🎅"]
  ];
  function startsWithEmoji(name) {
    return /^\p{Extended_Pictographic}/u.test(name);
  }
  /* Pair a generated name with its theme's emoji, at the start.
     A name already carrying one (the curated set) is returned
     untouched; a name with no mapped keyword stays plain. */
  function matchGroupEmoji(name) {
    if (!name || startsWithEmoji(name)) return name;
    for (var i = 0; i < GROUP_EMOJI_MATCH.length; i++) {
      if (name.indexOf(GROUP_EMOJI_MATCH[i][0]) > -1) return GROUP_EMOJI_MATCH[i][1] + " " + name;
    }
    return name;
  }
  function pickOf(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
  function genGroupName(avoid) {
    var B = GROUP_BANKS;
    var year = String(new Date().getFullYear());
    function build() {
      var name;
      // SPEC-SS-GROUPNAME-02: the curated emoji set, about one
      // roll in three — a sprinkle, not a flood. The no-repeat
      // re-roll below applies to emoji names exactly as to
      // plain ones, and the year suffix is unchanged.
      if (B.emoji && Math.random() < 1 / 3) { name = pickOf(B.emoji); }
      else {
      var p = pickOf(B.patterns);
      if (p === "adjNoun") name = pickOf(B.adj) + " " + pickOf(B.noun);
      else if (p === "theAdjNoun") name = B.theWord + " " + pickOf(B.noun) + " " + pickOf(B.adj);
      else if (p === "nounChaos") name = pickOf(B.stem.length ? B.stem : B.noun) + " " + pickOf(B.chaos);
      else if (p === "theNounChaos") name = "The " + pickOf(B.stem) + " " + pickOf(B.chaos);
      else if (p === "crewNoun") name = pickOf(B.crew) + " " + pickOf(B.noun);
      else if (p === "possNoun") name = B.poss + " " + pickOf(B.possNoun);
      else name = pickOf(B.fixed);
      }
      if (name.length <= 52 && Math.random() < 0.18) name += " " + year;
      return matchGroupEmoji(name);
    }
    var out = build();
    for (var i = 0; i < 12 && avoid && out === avoid; i++) out = build();
    return out;
  }

  /* SPEC-SS-GROUPNAME-03: the initial prefill — the first name
     a visitor sees always carries an emoji. Re-rolls the full
     pool until the name carries one (curated or keyword-matched);
     if that somehow never lands, takes the curated emoji set
     directly; if that set were ever empty, returns a plain
     full-pool name rather than leaving the field blank. */
  function genGroupNameFirst() {
    var name = genGroupName(null);
    for (var i = 0; i < 40 && !startsWithEmoji(name); i++) name = genGroupName(null);
    if (!startsWithEmoji(name) && GROUP_BANKS.emoji && GROUP_BANKS.emoji.length) {
      name = pickOf(GROUP_BANKS.emoji);
    }
    return name;
  }

  var LINKS_API = "https://pickmysecretsanta.com/api/links";
  var GROUPS_API = "https://pickmysecretsanta.com/api/groups";
  var BASE = "https://pickmysecretsanta.com";
  var MAX_PEOPLE = 200;

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function track(name, props) {
    // Two fleet analytics generations exist across the variant pages:
    // most define a global fleetTrack(); the flat-template pages
    // (remote teams, gift exchange) expose window.FA.track instead —
    // the same fallback order the pages' own helpers use.
    try {
      if (typeof fleetTrack === "function") { fleetTrack(name, props); return; }
      if (window.FA && typeof window.FA.track === "function") window.FA.track(name, props);
    } catch (e) {}
  }
  function groupSizeBucket(n) { return n <= 5 ? "3-5" : n <= 10 ? "6-10" : n <= 20 ? "11-20" : "21+"; }
  /* Release A (P0-1/P0-2/P0-4/P0-5, Nov 10, 2026): parity with
     site/app.js — one opaque 32-hex draw ID per draw (fresh crypto
     seed via trkHex in doDraw, record-level di beside payload p,
     never inside p); link_copied restored through one copy funnel;
     draw_started/setup_completed funnel middle; first-touch stamp
     from the existing fleet_ft2 store on draw_created only. */
  var currentDrawId = null;
  function validDrawId(v) { return typeof v === "string" && /^[a-f0-9]{32}$/.test(v) ? v : null; }
  function drawIdProps() { return currentDrawId ? { draw_id: currentDrawId } : {}; }
  /* Gen-2 exact chain (Nov 18, 2026): parent_draw_id for this
     module's draw_created. The homepage bridge hands the
     hand-back's parent over as prefill.parentDrawId (the
     cover door's chain, captured by the shell's
     applyWarmState); the session attribution store covers
     the card door's ?src=reveal&d= landing directly. A bare
     32-hex draw id only, re-validated at read; a direct
     draw stamps nothing. */
  var parentDrawId = null;
  /* SPEC-SS-REVEALBATCH-01: set via the prefill bridge by a
     hand-back landing; claimed by the first started draw. */
  var pendingStartSource = null;
  function parentDrawProps() {
    var pd = validDrawId(parentDrawId);
    if (!pd) {
      try {
        var a = JSON.parse(sessionStorage.getItem("ss_src_attr_v1") || "null");
        if (a && a.src === "reveal" && validDrawId(a.ref)) pd = a.ref;
      } catch (e) {}
    }
    return pd ? { parent_draw_id: pd } : {};
  }
  function mergeProps(base, extra) {
    var out = {};
    Object.keys(base || {}).forEach(function (k) { out[k] = base[k]; });
    Object.keys(extra || {}).forEach(function (k) { out[k] = extra[k]; });
    return out;
  }
  /* Release B (P1-1/P1-2): the share kit's funnel — one
     share_intent per tap with kind = native|whatsapp|sms|clipboard
     (channel mirrors kind), plus link_copied for clipboard only.
     Enums + draw_id only; the link rides the DOM href / clipboard
     text, never an event property. */
  function trackShareVia(kind, target) {
    track("share_intent", mergeProps({ tool: "secret-santa", channel: kind, kind: kind }, drawIdProps()));
    /* SPEC-SS-MEASURE-02 (Nov 23, 2026): link_copied's kind names
       WHAT was copied ("person-link" for the per-person copies
       below), not the channel, so they count on their own. */
    if (kind === "clipboard") track("link_copied", mergeProps({ tool: "secret-santa", kind: target || "clipboard" }, drawIdProps()));
  }
  function waHref(msg) { return "https://wa.me/?text=" + encodeURIComponent(msg); }
  // SPEC-SS-RESULTSKIT-01: smsHref removed with the SMS deep link (S3).
  function trackShareCopy(kind) {
    track("share_intent", mergeProps({ tool: "secret-santa", channel: "clipboard", kind: kind }, drawIdProps()));
    /* SPEC-SS-MEASURE-02: the group message carries every link,
       so its kind is "all-links"; "manage-link" already names
       its target and passes through. */
    var lcKind = kind === "message" ? "all-links" : kind;
    track("link_copied", mergeProps({ tool: "secret-santa", kind: lcKind }, drawIdProps()));
  }
  function firstTouchProps() {
    var out = { entry_source: "$direct" };
    try {
      var ft = JSON.parse(localStorage.getItem("fleet_ft2") || "null");
      if (ft) {
        if (typeof ft.s === "string" && ft.s) out.entry_source = ft.s.slice(0, 100);
        else if (typeof ft.r === "string" && ft.r) {
          try { var h = new URL(ft.r).hostname; if (h) out.entry_source = h.slice(0, 100); } catch (e) {}
        }
        if (typeof ft.u === "string" && ft.u) {
          try { out.entry_landing = new URL(ft.u).pathname.slice(0, 100); }
          catch (e) { out.entry_landing = ft.u.replace(/^https?:\/\/[^/]+/, "").split("?")[0].slice(0, 100); }
        }
      }
    } catch (e) {}
    if (!out.entry_landing) out.entry_landing = (location.pathname || "/").slice(0, 100);
    return out;
  }
  var drawStartedFired = false;
  var setupCompletedFired = false;
  var namesAddedRows = Object.create(null);
  function checkSetupState(rowId) {
    if (!drawStartedFired) {
      drawStartedFired = true;
      track("draw_started", { tool: "secret-santa", entry: "draw" });
    }
    if (rowId != null && !namesAddedRows[rowId]) {
      namesAddedRows[rowId] = true;
      // C7 shape: method rows, no count_bucket.
      track("names_added", { tool: "secret-santa", method: "rows" });
    }
    if (!setupCompletedFired) {
      var seen = Object.create(null), n = 0;
      gatherPeople().forEach(function (pp) {
        var k = pp.name.toLowerCase();
        if (k && !seen[k]) { seen[k] = true; n++; }
      });
      if (n >= 3) {
        setupCompletedFired = true;
        track("setup_completed", { tool: "secret-santa", people_count: n });
      }
    }
  }
  function todayISO() {
    var d = new Date();
    function p(n) { return (n < 10 ? "0" : "") + n; }
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
  }
  function copyText(text, btn, doneLabel) {
    function done() {
      if (!btn) return;
      var old = btn.textContent;
      btn.textContent = doneLabel || S.copied;
      setTimeout(function () { btn.textContent = old; }, 1600);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(function () { legacy(); });
    } else { legacy(); }
    function legacy() {
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand("copy"); done(); } catch (e) {}
      document.body.removeChild(ta);
    }
  }

  /* Share-kit transparency (Nov 10, 2026): named confirmation
     flashed on the tapped control, then restored. UI only. */
  function flashLabel(ctl, text) {
    if (ctl.getAttribute("data-kit-orig") == null) ctl.setAttribute("data-kit-orig", ctl.textContent);
    ctl.textContent = text;
    if (ctl._kitTimer) clearTimeout(ctl._kitTimer);
    ctl._kitTimer = setTimeout(function () { ctl.textContent = ctl.getAttribute("data-kit-orig"); }, 1800);
  }

  /* ---------------- build the form ---------------- */
  var card = el("div", "vd-card");
  var headEl = el("h2", "vd-h", S.heading);
  var subEl = el("p", "vd-sub", S.sub);
  card.appendChild(headEl);
  card.appendChild(subEl);

  var form = el("div", "vd-form");
  var share = el("div", "vd-share");
  share.hidden = true;
  card.appendChild(form);
  card.appendChild(share);
  mount.appendChild(card);

  var groupInput = el("input", "vd-input");
  groupInput.type = "text";
  groupInput.maxLength = 40;
  groupInput.placeholder = S.groupPh;
  var gl = el("label", "vd-label", S.groupLabel);
  gl.htmlFor = "vd-group-" + (mount.id || "tool");
  groupInput.id = gl.htmlFor;
  form.appendChild(gl);
  /* SPEC-SS-GROUPNAME-01: the field rides in a wrapper so the
     shuffle button can sit at its right end (48px target, the
     input's right padding keeps text clear of it). The field
     arrives prefilled with a generated name, set directly —
     no input event, no draft write: the value is a suggestion,
     not user content. groupAuto tracks that ownership: while
     it holds, the draft snapshot stores no group (the draft
     keeps only what the organizer actually put in, so the
     DRAFT-02 undo offer and the restore checks still see an
     untouched form as untouched), and the prefill bridge
     treats the field as empty for its own landings. Any real
     edit — typing, or a bridge/draft landing, which dispatches
     input — makes the value the organizer's own. A manual
     clear stays clear: nothing ever refills the field. */
  var groupAuto = true;
  var rollTimer = null;
  var groupWrap = el("div", "vd-groupwrap");
  groupWrap.appendChild(groupInput);
  var shuffleBtn = el("button", "vd-shuffle", "\uD83C\uDFB2");
  shuffleBtn.type = "button";
  shuffleBtn.setAttribute("aria-label", S.groupShuffleAria);
  shuffleBtn.title = S.groupShuffleAria;
  groupWrap.appendChild(shuffleBtn);
  form.appendChild(groupWrap);
  /* SPEC-SS-GROUPHINT-02 (Dec 6, 2026, Billy's annotated
     screenshot): the hint line under the group field is BACK.
     SPEC-SS-ONESCREEN-01 (Dec 5) retired GROUPNAME-03's line
     for ~50px; Billy then circled the field and asked for the
     guidance back ("have it be your company name or
     something"), and his ask wins over the cut. The line ships
     in compact form — one muted line at the field, tightened
     on phones by the ONESCREEN compact block — and the
     one-screen fit is re-earned by the 3-row default
     (SPEC-SS-ROWS3-01 below), never by dropping the hint. */
  form.appendChild(el("p", "vd-grouphint", S.groupHint));
  groupInput.value = genGroupNameFirst();
  groupInput.addEventListener("input", function () {
    groupAuto = false;
    if (rollTimer) {
      clearInterval(rollTimer); rollTimer = null;
      groupInput.classList.remove("vd-rolling");
    }
    if (groupInput.value.trim()) checkSetupState(null);
  });
  shuffleBtn.addEventListener("click", function () {
    // Counts only — the generated name itself never rides an event.
    track("group_name_shuffled", { tool: "secret-santa" });
    var next = genGroupName(groupInput.value || null);
    var reduce = false;
    try { reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) {}
    if (rollTimer) { clearInterval(rollTimer); rollTimer = null; }
    groupAuto = true;
    if (reduce) {
      groupInput.value = next;
      saveDraft();
      return;
    }
    // A brief slot-machine roll through a few candidates,
    // then settle on the keeper. Presentation only.
    groupInput.classList.add("vd-rolling");
    var steps = 0;
    rollTimer = setInterval(function () {
      steps++;
      if (steps >= 5) {
        clearInterval(rollTimer); rollTimer = null;
        groupInput.classList.remove("vd-rolling");
        groupInput.value = next;
        saveDraft();
      } else {
        groupInput.value = genGroupName(groupInput.value || null);
      }
    }, 55);
  });

  /* SPEC-SS-FORMORDER-01 (Nov 22, 2026): the roster sits above
     the budget — group name, names, budget, keep-apart pairs,
     Draw. (The optional organizer field that used to sit between
     budget and pairs left the form Nov 25, 2026 —
     SPEC-SS-THATSME-01 below.) This is a DOM-order note only;
     every field keeps its existing id, listeners, draft mirror
     and draw behavior. */

  form.appendChild(el("span", "vd-label", S.whoLabel));
  var peopleBox = el("div", "vd-people");
  form.appendChild(peopleBox);
  /* SPEC-SS-THATSME-01 (Billy's addition): the duplicate-name
     flag lives here — one line per duplicated name, rebuilt by
     refreshDupes on every roster change. It warns only; the
     draw keeps its own integrity check (see doDraw). */
  var dupeBox = el("div", "vd-dupebox");
  form.appendChild(dupeBox);
  var rowSeq = 0;
  /* SPEC-SS-THATSME-01: the marked roster row's id, or null.
     The mark is the organizer's own-row claim; it lives on the
     row (not on a name string), so editing the name keeps the
     mark, and removing the row clears it. */
  var meRowId = null;
  function addRow() {
    if (peopleBox.children.length >= MAX_PEOPLE) return;
    var row = el("div", "vd-person");
    row.dataset.rowId = String(++rowSeq);
    var name = el("input", "vd-input vd-name");
    name.type = "text";
    name.placeholder = S.namePh;
    name.maxLength = 40;
    name.setAttribute("aria-label", S.namePh);
    // SPEC-SS-ENTRY-01 (Nov 11, 2026): no interest picker on the row.
    // The interest rides as a hidden input with the class gatherPeople
    // has always read, defaulting to "surprise" silently (SS_CORE
    // pickGifts treats "surprise" exactly like the old blank default).
    var sel = el("input", "vd-interest");
    sel.type = "hidden";
    sel.value = "surprise";
    var me = el("button", "vd-me", S.meBtn);
    me.type = "button";
    me.setAttribute("aria-pressed", "false");
    me.addEventListener("click", function () {
      meRowId = (meRowId === row.dataset.rowId) ? null : row.dataset.rowId;
      paintMe();
      saveDraft();
    });
    var rm = el("button", "vd-remove", "×");
    rm.type = "button";
    rm.setAttribute("aria-label", "Remove");
    rm.addEventListener("click", function () {
      if (meRowId === row.dataset.rowId) meRowId = null;
      row.parentNode.removeChild(row);
      prunePairs();
      refreshPairSelects();
      paintMe();
      saveDraft();
    });
    name.addEventListener("input", refreshPairSelects);
    name.addEventListener("input", function () {
      if (name.value.trim()) checkSetupState(row.dataset.rowId);
    });
    row.appendChild(name);
    row.appendChild(sel);
    row.appendChild(me);
    row.appendChild(rm);
    peopleBox.appendChild(row);
    refreshPairSelects();
  }
  var addBtn = el("button", "vd-add", S.addPerson);
  addBtn.type = "button";
  addBtn.addEventListener("click", addRow);
  form.appendChild(addBtn);

  /* SPEC-SS-PASTE-01 (Nov 19, 2026): bulk paste entry. Typing
     eighteen names one field at a time is where big-group
     organizers stall (the Nov 19 incident organizer typed 18,
     twice); the roster usually already exists as a list in an
     email or a team chat. One optional panel beside the add
     button: paste text, it splits on lines, commas and
     semicolons, trims, drops empties and exact duplicates
     (against the pasted text and the names already in the
     form), and lands what fits through the same fill path a
     typed name takes — input events and all — so funnel
     counts, pair selects and the draft mirror see no
     difference. The note under the panel states the counts:
     what was taken, what was skipped, what did not fit.
     Typing is untouched; the panel is closed unless asked
     for, so the fast path gains no step.
     Placement (Dec 6, 2026, SPEC-SS-PASTEBELOW-01, Billy's
     annotated screenshot — reverses the Nov 24 placement):
     the button and the panel sit BELOW the name rows, right
     after + Add a person. Typing names is the first thing;
     paste is the alternative path underneath. */
  var pasteBtn = el("button", "vd-add vd-pastebtn", S.pasteList);
  pasteBtn.type = "button";
  form.insertBefore(pasteBtn, addBtn.nextSibling);
  var pastePanel = el("div", "vd-pastepanel");
  pastePanel.hidden = true;
  var pasteArea = el("textarea", "vd-input vd-pastearea");
  pasteArea.rows = 6;
  pasteArea.placeholder = S.pastePh;
  pasteArea.setAttribute("aria-label", S.pasteList);
  pastePanel.appendChild(pasteArea);
  var pasteRow = el("div", "vd-pasterow");
  var pasteAdd = el("button", "vd-pasteadd", S.pasteAdd);
  pasteAdd.type = "button";
  var pasteCancel = el("button", "vd-pastecancel", S.pasteCancel);
  pasteCancel.type = "button";
  pasteRow.appendChild(pasteAdd);
  pasteRow.appendChild(pasteCancel);
  pastePanel.appendChild(pasteRow);
  var pasteNote = el("p", "vd-pastenote");
  pasteNote.hidden = true;
  pastePanel.appendChild(pasteNote);
  form.insertBefore(pastePanel, pasteBtn.nextSibling);
  pasteBtn.addEventListener("click", function () {
    pastePanel.hidden = !pastePanel.hidden;
    if (!pastePanel.hidden) pasteArea.focus();
  });
  pasteCancel.addEventListener("click", function () {
    pastePanel.hidden = true;
    pasteNote.hidden = true;
  });
  function applyPastedNames(text) {
    var seen = Object.create(null);
    gatherPeople().forEach(function (p) { seen[p.name] = true; });
    var fresh = [], dupes = 0;
    String(text == null ? "" : text).split(/[\n,;]+/).forEach(function (raw) {
      var v = Array.from(String(raw).trim()).slice(0, 40).join("").trim();
      if (!v) return;
      if (seen[v]) { dupes++; return; }
      seen[v] = true;
      fresh.push(v);
    });
    var filledCount = gatherPeople().length;
    var added = Math.min(fresh.length, Math.max(0, MAX_PEOPLE - filledCount));
    var capped = fresh.length - added;
    if (added > 0) {
      var targets = fresh.slice(0, added);
      while (peopleBox.children.length < filledCount + added &&
             peopleBox.children.length < MAX_PEOPLE) addRow();
      var ti = 0, touched = [];
      for (var i = 0; i < peopleBox.children.length && ti < targets.length; i++) {
        var inp = peopleBox.children[i].querySelector(".vd-name");
        if (inp && !inp.value.trim()) { inp.value = targets[ti++]; touched.push(inp); }
      }
      touched.forEach(function (inp2) { inp2.dispatchEvent(new Event("input", { bubbles: true })); });
      refreshPairSelects();
      saveDraft();
    }
    return { added: added, dupes: dupes, capped: capped };
  }
  pasteAdd.addEventListener("click", function () {
    var res = applyPastedNames(pasteArea.value);
    pasteNote.textContent = S.pasteNote(res.added, res.dupes, res.capped);
    pasteNote.hidden = false;
    track("names_pasted", { tool: "secret-santa",
      added_bucket: groupSizeBucket(res.added),
      total_bucket: groupSizeBucket(gatherPeople().length) });
    if (res.added > 0) { pasteArea.value = ""; pastePanel.hidden = true; }
  });

  form.appendChild(el("span", "vd-label", S.budgetLabel));
  var chips = el("div", "vd-chips");
  chips.setAttribute("role", "group");
  var band = "m2550";
  var bandFree = false;
  var chipBtns = BANDS.map(function (b) {
    // SPEC-SS-COLDQA-04: display-only localization — the stored band
    // label stays the English canonical string (records, tokens and the
    // worker all key off it); only the chip's visible words translate.
    // The other three bands are bare ranges, identical in both languages.
    var btn = el("button", "vd-chip", ((ES || PT) && b.id === "u25") ? "Menos de $25" : b.label);
    btn.type = "button";
    btn.setAttribute("aria-pressed", b.id === band ? "true" : "false");
    btn.addEventListener("click", function () {
      bandFree = false;
      paintBudgetFree();
      band = b.id;
      chipBtns.forEach(function (c, i) { c.setAttribute("aria-pressed", BANDS[i].id === band ? "true" : "false"); });
      saveDraft();
    });
    chips.appendChild(btn);
    return btn;
  });
  form.appendChild(chips);

  /* Free-text budget (SPEC-SS-BUDGETFREE-01 parity, Task M): the
     fifth chip rides in the SAME box as the band chips, last in the
     second row (the box wraps 3 + 2; see .vd-chips in
     variant-draw.css, Nov 21, 2026). Safe here — this form reads
     its chips only through the chipBtns array, never by DOM
     position, and the free chip stays out of that array (app.js's
     classic form, whose loops do index #budgetChips children
     against BANDS, keeps its free chip in a separate box).
     Tapping it reveals the text field and the bands stop applying
     (picks fall back to the middle band); tapping any band chip
     turns free text back off. */
  var freeChip = el("button", "vd-chip", S.budgetFree);
  freeChip.type = "button";
  freeChip.setAttribute("aria-pressed", "false");
  chips.appendChild(freeChip);
  var freeWrap = el("div", "vd-freewrap");
  freeWrap.hidden = true;
  var freeLabel = el("label", "vd-label", S.budgetFreeLabel);
  freeLabel.htmlFor = "vd-budgetfree-" + (mount.id || "tool");
  var freeInput = el("input", "vd-input");
  freeInput.type = "text";
  freeInput.id = freeLabel.htmlFor;
  freeInput.maxLength = 30;
  freeInput.setAttribute("autocomplete", "off");
  freeInput.placeholder = S.budgetFreePh;
  freeWrap.appendChild(freeLabel);
  freeWrap.appendChild(freeInput);
  form.appendChild(freeWrap);
  function paintBudgetFree() {
    freeChip.setAttribute("aria-pressed", bandFree ? "true" : "false");
    freeWrap.hidden = !bandFree;
  }
  freeChip.addEventListener("click", function () {
    bandFree = true;
    band = "m2550";
    chipBtns.forEach(function (c) { c.setAttribute("aria-pressed", "false"); });
    paintBudgetFree();
    freeInput.focus();
    saveDraft();
  });
  /* The same cleaning app.js applies (SPEC-SS-BUDGETFREE-01):
     strip invisibles via SS_CORE, drop control chars and the
     replacement char, collapse whitespace, cap at the field's
     own 30 characters. Written as a code-point filter so the
     class boundaries stay exact. */
  var BUDGET_FREE_MAX = 30;
  function cleanBudgetFree(CORE, s) {
    var v = CORE.stripInvisible(String(s == null ? "" : s));
    v = Array.from(v).filter(function (ch) {
      var cp = ch.codePointAt(0);
      return !(cp < 0x20 || (cp >= 0x7f && cp <= 0x9f) || cp === 0xfffd);
    }).join("");
    v = v.replace(/\s+/g, " ").trim();
    return Array.from(v).slice(0, BUDGET_FREE_MAX).join("").trim();
  }
  function currentBudgetFree(CORE) {
    if (!bandFree) return "";
    return cleanBudgetFree(CORE, freeInput.value);
  }

  /* SPEC-SS-THATSME-01 (Nov 25, 2026, Billy's dogfood call): the
     optional organizer name field (SPEC-SS-TRANSPARENCY-01's
     field, restored Nov 21) is GONE. Billy's screenshot showed
     the confusion it caused: his name sat in the roster AND in
     the field, its commit auto-landed the name in the roster
     too (SPEC-SS-ORGPREFILL-01), and the keep-apart picker
     listed him twice. The organizer now marks their own roster
     row with the row's "That's me" toggle (addRow above), and
     the draw reads the marked row's name for payload.o / rec.o —
     the exact values the field used to supply, so the reveal
     cover's "set up this draw" line and both kits' own-card
     marking keep working unchanged. No mark = no o, exactly
     the old blank-field behavior. */

  var err = el("p", "vd-err");
  err.setAttribute("role", "alert");
  err.hidden = true;
  form.appendChild(err);

  /* keep-apart pairs */
  var pairs = []; // [rowIdA, rowIdB]
  var details = el("details", "vd-pairs");
  details.appendChild(el("summary", null, S.pairsSummary));
  details.appendChild(el("p", null, S.pairsHelp));
  var pairRow = el("div", "vd-pairrow");
  var selA = el("select", "vd-select");
  var selB = el("select", "vd-select");
  var pairAdd = el("button", "vd-pairadd", S.pairAdd);
  pairAdd.type = "button";
  pairRow.appendChild(selA);
  pairRow.appendChild(selB);
  pairRow.appendChild(pairAdd);
  details.appendChild(pairRow);
  var pairChips = el("div", "vd-pairchips");
  details.appendChild(pairChips);
  form.appendChild(details);

  function rowName(rowId) {
    var rows = peopleBox.children;
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].dataset.rowId === String(rowId)) {
        return rows[i].querySelector(".vd-name").value.trim();
      }
    }
    return "";
  }
  function refreshPairSelects() {
    [selA, selB].forEach(function (sel) {
      var cur = sel.value;
      sel.innerHTML = "";
      var rows = peopleBox.children;
      for (var i = 0; i < rows.length; i++) {
        var nm = rows[i].querySelector(".vd-name").value.trim();
        if (!nm) continue;
        var o = el("option", null, nm);
        o.value = rows[i].dataset.rowId;
        sel.appendChild(o);
      }
      if (cur) sel.value = cur;
    });
    renderPairChips();
    refreshDupes();
  }
  function prunePairs() {
    var alive = {};
    var rows = peopleBox.children;
    for (var i = 0; i < rows.length; i++) alive[rows[i].dataset.rowId] = true;
    pairs = pairs.filter(function (p) { return alive[String(p[0])] && alive[String(p[1])]; });
  }
  function renderPairChips() {
    pairChips.innerHTML = "";
    pairs.forEach(function (p, idx) {
      var label = rowName(p[0]) + S.pairSep + rowName(p[1]) + S.pairSuffix + " ×";
      var chip = el("button", "vd-pairchip", label);
      chip.type = "button";
      chip.addEventListener("click", function () {
        pairs.splice(idx, 1);
        renderPairChips();
        saveDraft();
      });
      pairChips.appendChild(chip);
    });
  }
  /* SPEC-SS-THATSME-01: paint the mark from meRowId — the
     marked row's toggle reads pressed, its name field carries
     the pine outline, and the toggle's label gains the check.
     One row at most: meRowId is a single id, and tapping the
     marked row's toggle is what clears it. */
  function paintMe() {
    var rows = peopleBox.children;
    for (var i = 0; i < rows.length; i++) {
      var on = meRowId != null && rows[i].dataset.rowId === String(meRowId);
      rows[i].classList.toggle("vd-isme", on);
      var btn = rows[i].querySelector(".vd-me");
      if (btn) {
        btn.setAttribute("aria-pressed", on ? "true" : "false");
        btn.textContent = on ? "\u2713 " + S.meBtn : S.meBtn;
      }
    }
  }
  /* The marked row's current name, trimmed — what the draw
     stores as o. "" when nothing is marked or the marked row
     is blank (a mark on a blank row claims nobody). */
  function meMarkedName() {
    if (meRowId == null) return "";
    var rows = peopleBox.children;
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].dataset.rowId === String(meRowId)) {
        return rows[i].querySelector(".vd-name").value.trim();
      }
    }
    return "";
  }
  /* Land the mark on a stored name (a draft's me, or a retired
     draft's org — see applyStoredDraft): only an exactly-one
     match, trimmed and case-insensitive, the rule ownNameFor
     resolves by. Zero or several matches drop the value
     silently; nothing here can resurrect the removed field. */
  function markRowByName(want) {
    var key = String(want == null ? "" : want).trim().toLowerCase();
    if (!key) return;
    var found = [];
    var rows = peopleBox.children;
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].querySelector(".vd-name").value.trim().toLowerCase() === key) {
        found.push(rows[i].dataset.rowId);
      }
    }
    if (found.length === 1) { meRowId = found[0]; paintMe(); }
  }
  /* The duplicate-name flag: two passes over the roster —
     count first (trimmed, case-insensitive), then mark every
     row in a duplicated set and state each duplicated name
     once, in roster order, under the roster. Warn only: it
     disables nothing and gates nothing. */
  function refreshDupes() {
    var counts = Object.create(null), spell = Object.create(null), order = [];
    var rows = peopleBox.children, keys = [];
    for (var i = 0; i < rows.length; i++) {
      var nm = rows[i].querySelector(".vd-name").value.trim();
      var key = nm.toLowerCase();
      keys.push(nm ? key : "");
      if (nm) {
        if (!counts[key]) { counts[key] = 0; spell[key] = nm; order.push(key); }
        counts[key]++;
      }
    }
    for (var j = 0; j < rows.length; j++) {
      rows[j].classList.toggle("vd-dupe", !!keys[j] && counts[keys[j]] > 1);
    }
    dupeBox.innerHTML = "";
    order.forEach(function (key) {
      if (counts[key] > 1) dupeBox.appendChild(el("p", "vd-dupeflag", S.dupeFlag(spell[key])));
    });
  }
  pairAdd.addEventListener("click", function () {
    var a = selA.value, b = selB.value;
    if (!a || !b || a === b) return;
    var dup = pairs.some(function (p) {
      return (String(p[0]) === a && String(p[1]) === b) || (String(p[0]) === b && String(p[1]) === a);
    });
    if (!dup) { pairs.push([a, b]); renderPairChips(); }
    saveDraft();
  });

  var drawBtn = el("button", "vd-draw", S.drawBtn);
  drawBtn.type = "button";
  form.appendChild(drawBtn);
  form.appendChild(el("p", "vd-note", S.note));

  /* SPEC-SS-ROWS3-01 (Dec 6, 2026, Billy): a fresh form opens
     with exactly 3 empty name rows — the minimum draw — and
     grows through + Add a person. (Was 4; his screenshot of a
     form grown to 7 rows is what a RETURNING draft looks
     like, not the fresh default.) Saved/restored draws keep
     their saved roster: the restore path below still grows
     the rows to match the record. */
  for (var i = 0; i < 3; i++) addRow();

  /* SPEC-SS-DRAFT-01 (Nov 18, 2026): the in-progress draft persists
     on this device only. The returning-visitor audit found the one
     true dead end in this flow: names, budget and keep-apart pairs
     lived in page memory, so an interrupted organizer came back to
     an empty form. Now the form mirrors itself into localStorage
     (ss_draft_v1) on every change — typing via the form's bubbling
     input events, taps via saveDraft() calls in the chip / pair /
     row handlers and at the end of the prefill bridge — and the
     restore below (through that same bridge) puts it back on
     return. Nothing new leaves the device: the draft is names,
     budget and pairs only, written nowhere until a draw exists,
     exactly the posture of the ss_draw_v1 record it sits beside.
     Completing a draw clears it (the saved-draw kit is the
     post-draw mechanism); the bar under the form names the state
     and carries the start-fresh clear. Names store deduplicated,
     the same cleaning the prefill bridge applies, and pairs store
     as index pairs into that list — a pair whose ends collapse to
     one name drops instead of pointing at a different person. */
  var DRAFT_KEY = "ss_draft_v1";
  var draftBar = el("div", "vd-draftbar");
  draftBar.hidden = true;
  var draftBarText = el("span", null, S.draftSaved);
  draftBar.appendChild(draftBarText);
  var draftClearBtn = el("button", "vd-draftclear", S.draftClear);
  draftClearBtn.type = "button";
  draftBar.appendChild(draftClearBtn);
  var draftUndoBtn = el("button", "vd-draftclear", S.draftUndo);
  draftUndoBtn.type = "button";
  draftUndoBtn.hidden = true;
  draftBar.appendChild(draftUndoBtn);
  form.appendChild(draftBar);
  var draftActive = false;
  /* SPEC-SS-DRAFT-02 (Nov 19, 2026): the draft lifecycle is
     observable and its storage never fails silently. The Nov 19
     diagnosis (an organizer retyped 18 names after a reload)
     could not be settled from data because saving, restoring
     and clearing emitted no events and saveDraft swallowed
     every storage error. Now: a storage helper tries
     localStorage, falls back to sessionStorage (which covers
     the same-tab reload shape under storage pressure), and
     reports which store took the write; draft_saved /
     draft_restored / draft_cleared carry the lifecycle, with
     names as size buckets only, never the names themselves. */
  var draftStorageKind = "none";
  function storeWrite(key, val) {
    try { localStorage.setItem(key, val); return "local"; } catch (e) {}
    try { sessionStorage.setItem(key, val); return "session"; } catch (e) {}
    return "none";
  }
  function storeRead(key) {
    try { var v = localStorage.getItem(key); if (v != null) return v; } catch (e) {}
    try { return sessionStorage.getItem(key); } catch (e) {}
    return null;
  }
  function storeClear(key) {
    try { localStorage.removeItem(key); } catch (e) {}
    try { sessionStorage.removeItem(key); } catch (e) {}
  }
  function namesBucket(n) { return n <= 0 ? "0" : groupSizeBucket(n); }
  var draftSavedSeen = -1;
  function trackDraftSaved(count) {
    if (draftSavedSeen === count) return;
    draftSavedSeen = count;
    track("draft_saved", { tool: "secret-santa",
      names_bucket: namesBucket(count), storage: draftStorageKind });
  }
  /* The Start-fresh undo (DRAFT-02): the cleared snapshot,
     kept in memory and mirrored to sessionStorage so the
     offer survives the reload this incident's organizer
     made in hopes of undoing the clear. */
  var DRAFT_UNDO_KEY = "ss_draft_undo_v1";
  var undoSnapshot = null;
  function dropUndo() {
    undoSnapshot = null;
    try { sessionStorage.removeItem(DRAFT_UNDO_KEY); } catch (e) {}
  }
  function paintDraftBar() {
    if (undoSnapshot) {
      draftBar.hidden = false;
      draftBarText.textContent = S.draftCleared;
      draftClearBtn.hidden = true;
      draftUndoBtn.hidden = false;
    } else {
      draftBar.hidden = !draftActive;
      draftBarText.textContent = S.draftSaved;
      draftClearBtn.hidden = false;
      draftUndoBtn.hidden = true;
    }
  }
  function draftSnapshot() {
    var people = gatherPeople();
    var names = [], firstIdx = Object.create(null);
    people.forEach(function (p) {
      if (firstIdx[p.name] == null) { firstIdx[p.name] = names.length; names.push(p.name); }
    });
    var idxOfRow = Object.create(null);
    people.forEach(function (p) { idxOfRow[p.rowId] = firstIdx[p.name]; });
    var prs = [];
    pairs.forEach(function (pr) {
      var a = idxOfRow[pr[0]], b = idxOfRow[pr[1]];
      if (a == null || b == null || a === b) return;
      var dup = prs.some(function (x) { return (x[0] === a && x[1] === b) || (x[0] === b && x[1] === a); });
      if (!dup) prs.push([a, b]);
    });
    return {
      // SPEC-SS-GROUPNAME-01: a generator-owned value is a
      // suggestion, not draft content — the store keeps only
      // what the organizer put in themselves.
      group: groupAuto ? "" : (window.SS_CORE ? window.SS_CORE.stripInvisible(groupInput.value) : groupInput.value).trim(),
      me: meMarkedName(),
      band: band,
      free: bandFree,
      bf: bandFree ? freeInput.value : "",
      names: names,
      pairs: prs
    };
  }
  function draftHasContent(d) {
    return !!(d.group || d.me || d.names.length || d.pairs.length || d.free || d.band !== "m2550");
  }
  function saveDraft() {
    var d = draftSnapshot();
    if (!draftHasContent(d)) {
      if (draftActive) {
        track("draft_cleared", { tool: "secret-santa", reason: "emptied" });
      }
      storeClear(DRAFT_KEY);
      draftActive = false;
    } else {
      // A live save retires any pending undo offer: the form
      // holds newer work than the snapshot kept.
      if (undoSnapshot) dropUndo();
      draftStorageKind = storeWrite(DRAFT_KEY, JSON.stringify({
        v: 1, group: d.group, me: d.me || "", band: d.band, free: d.free ? 1 : 0,
        bf: d.bf, names: d.names, pairs: d.pairs
      }));
      draftActive = true;
      trackDraftSaved(d.names.length);
    }
    paintDraftBar();
  }
  function clearDraft(reason) {
    if (reason && (draftActive || storeRead(DRAFT_KEY) != null)) {
      track("draft_cleared", { tool: "secret-santa", reason: reason });
    }
    storeClear(DRAFT_KEY);
    draftActive = false;
    paintDraftBar();
  }
  function clearForm() {
    // DRAFT-02: keep what is about to be cleared, so one
    // mistaken tap on Start fresh is recoverable — in this
    // tab at once, and after a reload via the mirror.
    var snap = draftSnapshot();
    if (draftHasContent(snap)) {
      undoSnapshot = {
        v: 1, group: snap.group, me: snap.me || "", band: snap.band, free: snap.free ? 1 : 0,
        bf: snap.bf, names: snap.names, pairs: snap.pairs
      };
      try { sessionStorage.setItem(DRAFT_UNDO_KEY, JSON.stringify(undoSnapshot)); } catch (e) {}
    }
    groupInput.value = "";
    // SPEC-SS-GROUPNAME-01: a cleared field stays cleared —
    // no generated refill, here or anywhere.
    groupAuto = false;
    if (rollTimer) {
      clearInterval(rollTimer); rollTimer = null;
      groupInput.classList.remove("vd-rolling");
    }
    meRowId = null;
    bandFree = false;
    band = "m2550";
    chipBtns.forEach(function (c, i) { c.setAttribute("aria-pressed", BANDS[i].id === band ? "true" : "false"); });
    paintBudgetFree();
    freeInput.value = "";
    while (peopleBox.children.length) peopleBox.removeChild(peopleBox.children[0]);
    pairs = [];
    /* A cleared form is a fresh form: 3 rows (SPEC-SS-ROWS3-01). */
    for (var i = 0; i < 3; i++) addRow();
    paintMe();
    renderPairChips();
    details.open = false;
    hideErr();
    clearDraft("start_fresh");
    paintDraftBar();
  }
  draftClearBtn.addEventListener("click", clearForm);
  draftUndoBtn.addEventListener("click", function () {
    if (!undoSnapshot) return;
    var ud = undoSnapshot;
    dropUndo();
    applyStoredDraft(ud);
    paintDraftBar();
  });
  form.addEventListener("input", saveDraft);

  /* ---------------- the draw (port of app.js doDraw) ---------------- */
  var lastRec = null;
  function showErr(msg) { err.textContent = msg; err.hidden = false; }
  function hideErr() { err.hidden = true; err.textContent = ""; }

  function gatherPeople() {
    var out = [];
    var rows = peopleBox.children;
    for (var i = 0; i < rows.length; i++) {
      var nm = rows[i].querySelector(".vd-name").value.trim();
      if (!nm) continue;
      out.push({
        rowId: rows[i].dataset.rowId,
        name: nm,
        interest: rows[i].querySelector(".vd-interest").value || "surprise"
      });
    }
    return out;
  }

  /* SPEC-SS-ORGPREFILL-01 is retired with the field
     (SPEC-SS-THATSME-01): committing a name in the old field
     used to land it in the roster, which is how Billy's draw
     ended up with his name twice. Nothing auto-lands a name
     in the roster any more — the organizer's row is a roster
     row like any other, claimed by its own toggle. */

  function longUrl(rec, link) {
    var base = BASE + "/?via=share#p=" + link.token;
    var ref = "";
    if (rec.trk && rec.trk.keys && rec.trk.keys[link.for]) ref = "&t=" + rec.trk.d + rec.trk.keys[link.for];
    if (rec.lang === "es" || rec.lang === "pt") ref += "&l=" + rec.lang;
    return base + ref;
  }
  function urlFor(rec, link) {
    if (rec.sl && rec.sl.codes && rec.sl.codes[link.for]) return BASE + "/s/" + rec.sl.codes[link.for];
    return longUrl(rec, link);
  }

  /* Guided send sequence (SPEC-SS-SENDSEQ-01, Nov 18, 2026):
     the kit walks the organizer down the roster. Handed-off
     state is the record's own sent list (ss_draw_v1, the same
     field the homepage kit keeps): a name lands there on a
     link copy or a completed share-sheet share on THIS device
     — never on a WhatsApp tap (the device cannot know that
     message was sent), and the words say "shared from this
     device", never sent/delivered/opened. paintKit restates
     the walk after every mark: progress line on top, the next
     person outlined, handed-off rows compact. A new draw is a
     new record with an empty list, so the walk restarts.
     SPEC-SS-HIERARCHY-01 (Nov 20, 2026): the kit's button
     weights follow the site rule — berry = start a draw; pine =
     send/share/manage; one filled button per decision point
     (here: the next person's Share, filled by the vd-next rule
     in variant-draw.css; Copy is outline in every row);
     secondaries outline/smaller; rare paths text-style; every
     tap target >=44px. */
  function handedList(rec) {
    if (!rec || !Array.isArray(rec.sent)) return [];
    var names = rec.links.map(function (l) { return l.for; });
    return rec.sent.filter(function (s) { return names.indexOf(s) !== -1; });
  }
  /* The organizer's own roster name, when known: the record's o,
     else the o riding in any link token. Resolved to the roster
     spelling, case-insensitively; "" when the field was left blank
     or the name matches nobody in the draw (an organizer who is
     not in the draw changes nothing). */
  function ownNameFor(rec) {
    if (!rec || !Array.isArray(rec.links)) return "";
    var raw = rec.o ? String(rec.o) : "";
    if (!raw) {
      for (var i = 0; i < rec.links.length; i++) {
        var p = null;
        try { p = CORE.parseToken(rec.links[i].token); } catch (e) {}
        if (p && p.o) { raw = String(p.o); break; }
      }
    }
    raw = raw.trim().toLowerCase();
    if (!raw) return "";
    for (var j = 0; j < rec.links.length; j++) {
      if (String(rec.links[j].for).trim().toLowerCase() === raw) return rec.links[j].for;
    }
    return "";
  }
  /* SPEC-SS-OWNCARD-01 (Nov 25, 2026): the organizer's own card
     is not a handoff — its reveal is opened, never shared — so
     the walk's count covers only the OTHER participants: the
     denominator is their number, and the organizer's name never
     counts as handed off, even on a legacy record that carries
     it in the sent list. No organizer marked: exactly the old
     arithmetic. */
  function othersTotal(rec) {
    return rec.links.length - (ownNameFor(rec) ? 1 : 0);
  }
  function handedOthers(rec) {
    var own = ownNameFor(rec);
    return handedList(rec).filter(function (s) { return s !== own; });
  }
  function paintKit(rec) {
    var sent = handedOthers(rec);
    var total = othersTotal(rec);
    var prog = share.querySelector(".vd-progress");
    if (prog) {
      prog.textContent = (total > 0 && sent.length === total)
        ? S.allHandedOff : S.sharedOf(sent.length, total);
    }
    var stillEl = share.querySelector(".vd-still");
    if (stillEl) {
      // SPEC-SS-CIRC-02: name who is left, not just the count —
      // the homepage kit has named them all along (app.js
      // buildProgress); the walk outlines the NEXT card, this
      // line names the whole remainder at a glance.
      var leftNames = [];
      rec.links.forEach(function (l) { if (l.for !== own && sent.indexOf(l.for) === -1) leftNames.push(l.for); });
      stillEl.textContent = (leftNames.length && sent.length < total) ? S.stillToSend(leftNames.join(", ")) : "";
      stillEl.hidden = !stillEl.textContent;
    }
    var toolLineEl = share.querySelector(".vd-sharetool");
    if (toolLineEl) toolLineEl.hidden = !(total > 0 && sent.length === total);
    var nextFound = false;
    var own = ownNameFor(rec);
    var ownRow = null;
    var rows = share.querySelectorAll(".vd-link");
    rows.forEach(function (row) {
      var name = row.getAttribute("data-for");
      var done = sent.indexOf(name) !== -1;
      var isOwn = !!own && name === own;
      row.classList.toggle("vd-done", done);
      row.classList.toggle("vd-own", isOwn);
      var isNext = !done && !isOwn && !nextFound;
      if (isNext) nextFound = true;
      if (isOwn && !done) ownRow = row;
      row.classList.toggle("vd-next", isNext);
      if (done) {
        var url = row.querySelector(".vd-url");
        if (url) url.textContent = S.sharedMark;
      }
    });
    // The organizer's own card is the walk's last stop, never its
    // first (the Nov 21 sim's item 8): it takes the outline only
    // when every other card has been handed off.
    if (!nextFound && ownRow) ownRow.classList.add("vd-next");
  }
  function markHanded(rec, name) {
    if (!rec || !Array.isArray(rec.links)) return;
    if (!Array.isArray(rec.sent)) rec.sent = [];
    if (rec.sent.indexOf(name) === -1) {
      var was = handedOthers(rec).length;
      rec.sent.push(name);
      saveRec(rec);
      if (was < othersTotal(rec) && handedOthers(rec).length === othersTotal(rec) && othersTotal(rec) > 0) {
        var props = { tool: "secret-santa", people_count: rec.links.length };
        var did = validDrawId(rec.did) || validDrawId(currentDrawId);
        if (did) props.draw_id = did;
        track("kit_all_handed_off", props);
      }
    }
    disarmGuardHistory();
    paintKit(rec);
  }

  /* Exit guard (SPEC-SS-EXITGUARD-01, Nov 18, 2026): catches the
     organizer who leaves the results screen having handed off
     ZERO links — in the Nov 18 histogram, 9 of the 17 verified
     draws with zero confirmed recipients had an organizer who
     took no share action at all after the draw. One interruption
     per draw per device: the line, the first unshared person's
     Share button (Copy in no-share-sheet mode) running the kit's
     own mechanics, and a dismiss. Anyone who hands off even one
     link never sees it; the happy path gains no taps, no screens.
     Triggers: in-app navigation away (outbound link clicks and
     the kit's Start again), the browser Back button (one pushed
     history state, consumed silently the moment the guard
     disarms), and beforeunload as a best-effort native prompt —
     most mobile browsers ignore beforeunload, stated plainly. */
  var GUARD_KEY = "ss_guard_v1";
  var guardRec = null;
  var guardPending = null;
  var guardPushedDid = null;
  var guardPopSuppress = false;
  function guardDid(rec) {
    return (rec && validDrawId(rec.did)) || validDrawId(currentDrawId);
  }
  function guardShownList() {
    try {
      var v = JSON.parse(localStorage.getItem(GUARD_KEY) || "[]");
      return Array.isArray(v) ? v : [];
    } catch (e) { return []; }
  }
  function guardWasShown(did) {
    return !!did && guardShownList().indexOf(did) !== -1;
  }
  function guardMarkShown(did) {
    if (!did || guardWasShown(did)) return;
    var list = guardShownList();
    list.push(did);
    try { localStorage.setItem(GUARD_KEY, JSON.stringify(list.slice(-20))); } catch (e) {}
  }
  function guardApplies() {
    if (!guardRec || share.hidden) return false;
    if (handedList(guardRec).length > 0) return false;
    return !guardWasShown(guardDid(guardRec));
  }
  function guardProps() {
    var p = { tool: "secret-santa" };
    var did = guardDid(guardRec);
    if (did) p.draw_id = did;
    return p;
  }
  function showGuard(pending) {
    if (!guardApplies()) return false;
    var rec = guardRec;
    var sent = handedList(rec);
    var first = null;
    var ownGuard = ownNameFor(rec);
    rec.links.forEach(function (l) {
      if (!first && sent.indexOf(l.for) === -1 && l.for !== ownGuard) first = l;
    });
    if (!first) {
      rec.links.forEach(function (l) {
        if (!first && sent.indexOf(l.for) === -1) first = l;
      });
    }
    if (!first) return false;
    guardMarkShown(guardDid(rec));
    track("exit_guard_shown", guardProps());
    var wrap = el("div", "vd-guard");
    wrap.setAttribute("role", "dialog");
    wrap.setAttribute("aria-modal", "true");
    var card = el("div", "vd-guard-card");
    card.appendChild(el("p", "vd-guard-line", S.guardLine));
    var url = urlFor(rec, first);
    var msg = S.personMsg(rec.customGroup ? rec.group : "", rec.bf || rec.budget, url, first.for);
    if (navigator.share) {
      var sh = el("button", "vd-sharebtn vd-guard-share", S.shareMsgFor(first.for));
      sh.type = "button";
      sh.addEventListener("click", function () {
        navigator.share({ title: SHARE_TITLE, text: msg })
          .then(function () {
            trackShareVia("native");
            markHanded(rec, first.for);
            track("exit_guard_shared", guardProps());
            guardPending = null;
            wrap.remove();
          })
          .catch(function () {});
      });
      card.appendChild(sh);
    } else {
      var cp = el("button", "vd-sharebtn vd-guard-share", S.copyFor(first.for));
      cp.type = "button";
      cp.addEventListener("click", function () {
        trackShareVia("clipboard", "person-link");
        markHanded(rec, first.for);
        track("exit_guard_shared", guardProps());
        copyText(msg, cp, S.confirmCopied(first.for));
        guardPending = null;
        setTimeout(function () { wrap.remove(); }, 400);
      });
      card.appendChild(cp);
    }
    var later = el("button", "vd-guard-later", S.guardLater);
    later.type = "button";
    later.addEventListener("click", function () {
      track("exit_guard_dismissed", guardProps());
      var p = guardPending;
      guardPending = null;
      wrap.remove();
      if (p && p.type === "nav" && p.href) location.href = p.href;
      else if (p && p.type === "again") {
        share.hidden = true;
        form.hidden = false;
        setFormChrome(true);
        mount.scrollIntoView({ block: "start" });
      }
    });
    card.appendChild(later);
    wrap.appendChild(card);
    mount.appendChild(wrap);
    guardPending = pending || null;
    return true;
  }
  function armGuard(rec) {
    guardRec = rec;
    var did = guardDid(rec);
    if (did && guardPushedDid !== did && guardApplies()) {
      guardPushedDid = did;
      try { history.pushState({ ssExitGuard: did }, ""); } catch (e) {}
    }
  }
  function disarmGuardHistory() {
    // The first handoff disarms the guard for good; consume the
    // pushed state so Back behaves exactly as it did before.
    if (guardPushedDid && guardRec && guardDid(guardRec) === guardPushedDid) {
      guardPushedDid = null;
      guardPopSuppress = true;
      try { history.back(); } catch (e) { guardPopSuppress = false; }
    }
  }
  window.addEventListener("popstate", function () {
    if (guardPopSuppress) { guardPopSuppress = false; return; }
    if (guardApplies()) showGuard({ type: "back" });
  });
  window.addEventListener("beforeunload", function (e) {
    if (!guardApplies()) return;
    // The native prompt is the one interruption on this path;
    // it counts as the draw's showing, so it never repeats.
    guardMarkShown(guardDid(guardRec));
    e.preventDefault();
    e.returnValue = "";
  });
  document.addEventListener("click", function (e) {
    if (!guardApplies()) return;
    var a = e.target && e.target.closest ? e.target.closest("a[href]") : null;
    if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
    var href = a.getAttribute("href") || "";
    if (!href || href.charAt(0) === "#") return;
    if (mount.contains(a)) return;
    e.preventDefault();
    showGuard({ type: "nav", href: a.href });
  }, true);

  /* SPEC-SS-RESULTSTRIM-01 (Nov 19, 2026): the results state
     REPLACES the form state. The card header, the intro and the
     prefill note are form chrome: they leave the screen when a
     draw completes (they used to stack above the results, six
     text blocks before the first Share button) and come back
     with the form. The prefill note returns only if it was
     actually showing. */
  function setFormChrome(show) {
    headEl.hidden = !show;
    subEl.hidden = !show;
    prefillNote.hidden = !(show && prefillNote.textContent);
  }

  /* Sealed envelope (Nov 26, 2026): each kit card's name block is
     a sealed envelope — paper, V flap, wax seal, the person's name
     on the face, one sealed line under it. The sealing is among
     players only ("only {name} can open it" — the private link is
     theirs to open); it is a presentation of the link, never a
     claim about storage: the form's server-readable note stands
     untouched. The organizer's own envelope carries the existing
     yours pill and the first-person sealed line. Flap and seal
     are decorative-hidden; the name and the sealed line are real
     text (the name lives only here now). */
  function kitEnvelope(name, own) {
    var env = el("div", "env env-sm");
    var flap = el("span", "env-flap");
    flap.setAttribute("aria-hidden", "true");
    var seal = el("span", "env-seal", "\u2744");
    seal.setAttribute("aria-hidden", "true");
    env.appendChild(flap);
    env.appendChild(seal);
    env.appendChild(el("span", "env-name", name));
    env.appendChild(el("span", "env-sealedline", own ? S.sealedYours : S.sealedFor(name)));
    if (own) env.appendChild(el("span", "vd-yours", S.yoursMark));
    return env;
  }

  function renderShare(rec) {
    // SPEC-SS-CIRC-02: the kit replaces the restore strip —
    // whichever draw is being (re)rendered, the strip has done
    // its job the moment the kit is on screen.
    if (restoreStripEl) { restoreStripEl.remove(); restoreStripEl = null; }
    share.innerHTML = "";
    share.appendChild(el("h3", "vd-h3", S.kitHead));
    share.appendChild(el("p", "vd-explainer", S.kitExplainer));
    if (rec.isRedraw) {
      var rn = el("p", "vd-redraw", S.redrawNote);
      share.appendChild(rn);
    }
    // Nov 21, 2026 (full-flow sim, Opportunity 10): a draw whose
    // short-link minting failed completes with long links and,
    // until now, looked exactly like a normal draw while silently
    // having no manage page and no opened tracking. Say so, keyed
    // on the same state the draw_links_minted telemetry records
    // as link_type "long-fallback": mint settled, no short codes.
    if (rec.mintSettled && !rec.sl) {
      share.appendChild(el("p", "vd-fallback", S.fallbackNote));
    }
    share.appendChild(el("p", "vd-progress", ""));
    share.appendChild(el("p", "vd-still", ""));
    // SPEC-SS-SHAREKIT-01 (Nov 20, 2026): the share-the-tool line —
    // the kit's one quiet ask, rendered hidden and shown by
    // paintKit only in the kit_all_handed_off state, never before
    // (the kit's job mid-flow is the handoff; nothing competes).
    var toolLine = el("p", "vd-sharetool", S.shareToolPre);
    var toolLink = el("a", null, S.shareToolLink);
    toolLink.href = "/share?src=manage";
    toolLine.appendChild(toolLink);
    toolLine.hidden = true;
    share.appendChild(toolLine);
    var box = el("div", "vd-links");
    // Large draws (Nov 26, 2026): past a dozen people the kit
    // wears the compact envelope density (variant-draw.css), so
    // a 20-person results screen stays close to its old length.
    if (rec.links.length > 12) box.classList.add("vd-many");
    var ownForKit = ownNameFor(rec);
    rec.links.forEach(function (link) {
      var row = el("div", "vd-link");
      row.setAttribute("data-for", link.for);
      var who = el("div", "vd-who");
      who.appendChild(kitEnvelope(link.for, !!(ownForKit && link.for === ownForKit)));
      var short = !!(rec.sl && rec.sl.codes && rec.sl.codes[link.for]);
      // SPEC-SS-COLDQA-03: a person's link is never printed as page text
      // here either — copy-only, exactly like the homepage share screen.
      // The URL rides the Copy button below; the row just says it is ready.
      who.appendChild(el("span", "vd-url", (short || rec.mintSettled) ? S.linkReady : S.preparing));
      var url = urlFor(rec, link);
      var msg = S.personMsg(rec.customGroup ? rec.group : "", rec.bf || rec.budget, url, link.for);
      var acts = el("div", "vd-actions");
      /* SPEC-SS-OWNCARD-01 (Nov 25, 2026): the organizer's own
         card gets its own actions — first person, reveal-first.
         "See my match" opens the organizer's own private link in
         a new tab (the reveal records the open, exactly as it
         does for any recipient); "Copy my link" keeps the bare
         link for safekeeping. The own card never offers Share /
         Copy-message — nobody sends their own link to themselves
         — and it never enters the shared count (paintKit). */
      if (ownForKit && link.for === ownForKit) {
        var see = el("a", "vd-sharebtn vd-seematch", S.seeMyMatch);
        see.href = url;
        see.target = "_blank";
        see.rel = "noopener";
        acts.appendChild(see);
        var cpMine = el("button", "vd-copy", S.copyMyLink);
        cpMine.type = "button";
        cpMine.setAttribute("aria-label", S.copyMyLink);
        cpMine.addEventListener("click", function () {
          trackShareVia("clipboard", "own-link");
          copyText(url, cpMine);
        });
        acts.appendChild(cpMine);
      } else if (navigator.share) {
        /* SPEC-SS-ONEMSG-01 (Nov 25, 2026 — Billy-approved scope
           addition): ONE button per person, and it always carries
           the full message — the text with the link inside it and
           the honesty lines intact. The bare-link share is gone:
           a link alone tells the recipient nothing about keeping
           it private. A cancelled sheet marks nothing. */
        var sh1 = el("button", "vd-sharebtn", S.shareMsgFor(link.for));
        sh1.type = "button";
        sh1.setAttribute("aria-label", S.shareMsgFor(link.for));
        sh1.addEventListener("click", function () {
          // Success-only: kind=native fires on resolve, never on cancel.
          // The named confirmation rides the same resolve-only path.
          navigator.share({ title: SHARE_TITLE, text: msg })
            .then(function () { trackShareVia("native"); markHanded(rec, link.for); flashLabel(sh1, S.confirmSharedMsg(link.for)); })
            .catch(function () {});
        });
        acts.appendChild(sh1);
      } else {
        // No share sheet (most desktops): the same single button
        // copies the full message instead, labelled as a copy.
        var cp1 = el("button", "vd-copy", S.copyFor(link.for));
        cp1.type = "button";
        cp1.setAttribute("aria-label", S.copyFor(link.for));
        cp1.addEventListener("click", function () {
          trackShareVia("clipboard", "person-link");
          markHanded(rec, link.for);
          copyText(msg, cp1, S.confirmCopied(link.for));
        });
        acts.appendChild(cp1);
      }
      // SPEC-SS-KITGRID-01 (Nov 20, 2026): the pair renders in a
      // fixed two-column grid (variant-draw.css); on long names
      // the labels step down a size so they wrap inside the
      // button instead of stretching it. Stepped from the real
      // label length, so ES/PT labels step on their own lengths.
      var maxLbl = 0;
      for (var lblI = 0; lblI < acts.children.length; lblI++) {
        maxLbl = Math.max(maxLbl, acts.children[lblI].textContent.length);
      }
      var stepCls = maxLbl > 30 ? "btn-l4" : (maxLbl > 28 ? "btn-l3" : (maxLbl > 21 ? "btn-l2" : null));
      if (stepCls) {
        for (var lblJ = 0; lblJ < acts.children.length; lblJ++) acts.children[lblJ].classList.add(stepCls);
      }
      row.appendChild(who);
      row.appendChild(acts);
      box.appendChild(row);
    });
    share.appendChild(box);

    // SPEC-SS-LABEL-01 (Nov 18, 2026): no group-note line here any
    // more. The buttons say what they carry now — "Share/Copy
    // {name}'s link" per person vs "Share/Copy the group
    // announcement" — so the old "group message has no match
    // links" explainer is unnecessary and is gone.
    // SPEC-SS-RESULTSKIT-01 (S4): ONE group button, ONE group text —
    // the button shares when a native sheet exists, copies otherwise,
    // and both paths carry the same group message (no link in it).
    var groupText = S.groupMsgHead(rec.customGroup ? rec.group : "", rec.bf || rec.budget) + S.groupMsgTail;
    if (navigator.share) {
      var gBtn = el("button", "vd-msg", S.groupShare);
      gBtn.type = "button";
      gBtn.addEventListener("click", function () {
        navigator.share({ title: SHARE_TITLE, text: groupText })
          .then(function () { trackShareVia("native"); flashLabel(gBtn, S.groupConfirmShared); })
          .catch(function () {});
      });
      share.appendChild(gBtn);
    } else {
      var msgBtn = el("button", "vd-msg", S.groupMsg);
      msgBtn.type = "button";
      msgBtn.addEventListener("click", function () {
        trackShareCopy("message");
        copyText(groupText, msgBtn, S.groupConfirmCopied);
      });
      share.appendChild(msgBtn);
    }

    if (rec.sl && rec.sl.m) {
      var mg = el("div", "vd-manage");
      mg.appendChild(el("span", "vd-label", S.manageLabel));
      var murl = BASE + "/g/" + rec.sl.m;
      // SPEC-SS-COLDQA-03: the organizer URL is copy-only too, never
      // printed as page text (same presentation as everywhere else).
      var btns = el("div", "vd-manage-btns");
      var mc = el("button", "vd-copy", S.manageCopy);
      mc.type = "button";
      mc.addEventListener("click", function () {
        trackShareCopy("manage-link");
        copyText(murl, mc);
      });
      var mo = el("a", "vd-manage-open", S.manageOpen);
      mo.href = murl;
      mo.target = "_blank";
      mo.rel = "noopener";
      btns.appendChild(mc);
      btns.appendChild(mo);
      mg.appendChild(btns);
      share.appendChild(mg);
    }

    // Nov 23, 2026 (Billy's order): the printable-slips card and
    // the Start over button are REMOVED from this handoff screen.
    // The kit now ends at the organizer actions above. Printable
    // slips survive only on the manage page, behind its own
    // declaration gate (app.js renderManage / showSlipsGate);
    // slips.js and the slips string tables stay loaded for it.
    paintKit(rec);
    armGuard(rec);
  }

  function trkHex(CORE, chars) {
    var rnd = CORE.rng(CORE.randomSeed());
    var out = "";
    while (out.length < chars) out += Math.floor(rnd() * 4294967296).toString(16).padStart(8, "0");
    return out.slice(0, chars);
  }
  function makeTrk(CORE, names) {
    var keys = Object.create(null);
    names.forEach(function (nm) { keys[nm] = trkHex(CORE, 12); });
    return { d: trkHex(CORE, 16), keys: keys };
  }
  function saveRec(rec) {
    // isRedraw is this module's render state, not a record field —
    // the homepage's ss_draw_v1 shape never carries it.
    var keep = rec.isRedraw;
    delete rec.isRedraw;
    try { localStorage.setItem("ss_draw_v1", JSON.stringify(rec)); } catch (e) {}
    rec.isRedraw = keep;
  }

  function mintShortLinks(CORE, rec) {
    var settled = false;
    function settle(ok) {
      if (settled) return;
      settled = true;
      rec.mintSettled = true;
      if (!ok) renderShare(rec);
    }
    var mintedFired = false;
    function fireMinted(linkType, manage) {
      if (mintedFired) return;
      mintedFired = true;
      track("draw_links_minted", mergeProps({ tool: "secret-santa", people_count: rec.links.length, link_type: linkType, manage: manage, group_size_bucket: groupSizeBucket(rec.links.length) }, validDrawId(rec.did) ? { draw_id: rec.did } : {}));
    }
    try {
      var jobs = rec.links.map(function (link) {
        var payload = CORE.parseToken(link.token);
        if (!payload) return Promise.resolve(null);
        if (rec.lang === "es" || rec.lang === "pt") payload.l = rec.lang;
        var t = rec.trk && rec.trk.keys ? rec.trk.d + rec.trk.keys[link.for] : null;
        return fetch(LINKS_API, {
          method: "POST",
          headers: { "Content-Type": "text/plain" },
          body: JSON.stringify({ p: payload, t: t, names: rec.names, di: rec.did || undefined })
        }).then(function (r) { return r.ok ? r.json() : null; })
          .then(function (data) {
            return data && typeof data.code === "string" ? { name: link.for, code: data.code } : null;
          })
          .catch(function () { return null; });
      });
      Promise.all(jobs).then(function (results) {
        var codes = Object.create(null);
        var allOk = results.length === rec.links.length;
        results.forEach(function (r) { if (r) codes[r.name] = r.code; else allOk = false; });
        if (!allOk || Object.keys(codes).length !== rec.links.length) { fireMinted("long-fallback", false); settle(false); return; }
        rec.sl = { codes: codes };
        saveRec(rec);
        renderShare(rec);
        var groupBody = {
          v: 1, g: rec.group, b: rec.budget, date: rec.date, pairs: rec.pairs,
          d: rec.trk.d,
          people: rec.links.map(function (link) {
            return { n: link.for, c: codes[link.for], k: rec.trk.keys[link.for] };
          })
        };
        // SPEC-SS-BUDGETFREE-01 parity (Task M): the group record
        // carries the free-text budget beside the fallback band,
        // so the manage page shows the organizer's own words.
        if (rec.bf) groupBody.bf = rec.bf;
        // SPEC-SS-MANAGEFIX-01: the keep-apart pairs, as names
        // (the worker stores them only on a full validation).
        if (rec.ex && rec.ex.length) groupBody.ex = rec.ex;
        if (rec.lang === "es" || rec.lang === "pt") groupBody.lang = rec.lang;
        if (validDrawId(rec.did)) groupBody.di = rec.did;
        return fetch(GROUPS_API, {
          method: "POST",
          headers: { "Content-Type": "text/plain" },
          body: JSON.stringify(groupBody)
        }).then(function (r) { return r.ok ? r.json() : null; })
          .then(function (data) {
            if (data && typeof data.code === "string") {
              rec.sl.m = data.code;
              saveRec(rec);
              renderShare(rec);
              fireMinted("short", true);
              settle(true);
            } else { fireMinted("long-fallback", false); settle(false); }
          })
          .catch(function () { fireMinted("long-fallback", false); settle(false); });
      }).catch(function () { settle(false); });
    } catch (e) { settle(false); }
  }

  /* Delight pass (Nov 23, 2026): the draw ceremony. On the pages
     that opt in (window.__SS_DELIGHT__, set by delight.js — the
     three entry pages and the ES/PT landers), the entered names
     cycle in a small strip above the kit while the short links
     mint, so the tap on Draw has a visible moment. Pure
     presentation: it reads rec.names and rec.mintSettled only,
     fires no events, and touches nothing the draw computed —
     links, records and telemetry are byte-for-byte what they
     were without it. It stops at the later of the mint settling
     and ~600ms, never runs past a 6s cap even if the mint hangs,
     stops when the kit closes, and removes itself. Reduced
     motion (and every non-opt-in page) keeps today's instant
     behavior. */
  var ceremonyTimer = null;
  function stopCeremony() {
    if (ceremonyTimer) { clearInterval(ceremonyTimer); ceremonyTimer = null; }
    var old = mount.querySelector(".vd-ceremony");
    if (old && old.parentNode) old.parentNode.removeChild(old);
  }
  function startCeremony(rec) {
    stopCeremony();
    if (!window.__SS_DELIGHT__) return;
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    var names = (rec && rec.names) || [];
    if (names.length < 2) return;
    var box = el("div", "vd-ceremony");
    box.setAttribute("role", "status");
    box.appendChild(el("span", null, S.shuffling));
    var nameEl = el("b", null, "");
    box.appendChild(nameEl);
    card.insertBefore(box, share);
    var order = names.slice();
    for (var i = order.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var tmp = order[i]; order[i] = order[j]; order[j] = tmp;
    }
    var idx = 0;
    var t0 = Date.now();
    function tick() {
      nameEl.textContent = order[idx % order.length];
      idx++;
      var elapsed = Date.now() - t0;
      if (share.hidden || (rec.mintSettled && elapsed >= 600) || elapsed >= 6000) stopCeremony();
    }
    tick();
    ceremonyTimer = setInterval(tick, 110);
  }

  /* SPEC-SS-FINALITY-01 (Nov 29, 2026): the finality warning.
     Born from the Nov 29 Lima organizer: a complete draw, all 17
     links handed out, then two silent redraws — the old links
     still work, so two match sets can circulate for one group
     and nobody sees a problem. The draws themselves stay exactly
     as they were (both remain valid; nothing is invalidated);
     what was missing is the moment where the organizer is TOLD.
     When a new draw's roster substantially matches the saved
     draw on this device AND that draw already handed at least
     one link off — the kit's own handed-off count, where the
     organizer's own card never counts — the completed-draw tail
     (finishDraw) holds, and the warning renders in place of the
     new kit: Keep sending resumes the FIRST draw's kit from its
     record, marks and short links intact; Draw again anyway
     runs the tail exactly as an unwarned draw does. A completed
     draw that never handed a link off never warns — redrawing
     an unsent draw breaks nothing. Roster match, on trimmed
     lower-cased names: identical, or a symmetric difference of
     at most 2 (one name swapped, added or removed, at any group
     size), or at least 80% of each roster present in the other.
     Telemetry is counts only — shown / resumed / proceeded,
     never a name. */
  var pendingDraw = null;
  function rosterMatch(newNames, prevNames) {
    function key(s) { return String(s || "").trim().toLowerCase(); }
    var counts = Object.create(null);
    prevNames.forEach(function (n) { var k = key(n); counts[k] = (counts[k] || 0) + 1; });
    var inter = 0;
    newNames.forEach(function (n) {
      var k = key(n);
      if (counts[k] > 0) { counts[k]--; inter++; }
    });
    var symdiff = (newNames.length - inter) + (prevNames.length - inter);
    if (symdiff <= 2) return true;
    return inter >= 0.8 * newNames.length && inter >= 0.8 * prevNames.length;
  }
  function finalityPrev(people) {
    var prev = loadSavedDraw();
    if (!prev || !Array.isArray(prev.names) || prev.names.length < 3) return null;
    if (handedOthers(prev).length < 1) return null;
    var names = people.map(function (p) { return p.name; });
    if (!rosterMatch(names, prev.names)) return null;
    return prev;
  }
  function renderFinalityWarning(prev) {
    // The restore strip's door is subsumed — the warning below
    // carries the same resume, one step stronger.
    if (restoreStripEl) { restoreStripEl.remove(); restoreStripEl = null; }
    form.hidden = true;
    setFormChrome(false);
    share.hidden = false;
    share.innerHTML = "";
    var box = el("div", "vd-finality");
    box.appendChild(el("p", "vd-finality-line", S.finalityBody));
    var sent = handedOthers(prev);
    var total = othersTotal(prev);
    box.appendChild(el("p", "vd-restore-sub", S.sharedOf(sent.length, total)));
    var ownP = ownNameFor(prev);
    var left = [];
    prev.links.forEach(function (l) { if (l.for !== ownP && sent.indexOf(l.for) === -1) left.push(l.for); });
    if (left.length) box.appendChild(el("p", "vd-restore-sub", S.stillToSend(left.join(", "))));
    var btns = el("div", "vd-restore-btns");
    var keep = el("button", "vd-sharebtn vd-finality-keep", S.finalityKeep);
    keep.type = "button";
    keep.addEventListener("click", resumeFirstDraw);
    btns.appendChild(keep);
    var again = el("button", "vd-restore-hide vd-finality-again", S.finalityAgain);
    again.type = "button";
    again.addEventListener("click", proceedPendingDraw);
    btns.appendChild(again);
    box.appendChild(btns);
    share.appendChild(box);
    track("redraw_warning_shown", { tool: "secret-santa", people_count: prev.names.length });
    mount.scrollIntoView({ block: "start" });
  }
  function resumeFirstDraw() {
    if (!pendingDraw) return;
    var prev = pendingDraw.prev;
    pendingDraw = null;
    track("redraw_warning_resumed", { tool: "secret-santa", people_count: prev.names.length });
    // The mint settled when the first draw was made; say so, so
    // the resumed kit reads "Link ready", never "Preparing" —
    // the CIRC-02 restore posture, through the same door.
    prev.mintSettled = true;
    lastRec = prev;
    form.hidden = true;
    setFormChrome(false);
    share.hidden = false;
    renderShare(prev);
    mount.scrollIntoView({ block: "start" });
  }
  function proceedPendingDraw() {
    if (!pendingDraw) return;
    var p = pendingDraw;
    pendingDraw = null;
    track("redraw_warning_proceeded", { tool: "secret-santa", people_count: p.people.length });
    finishDraw(p.CORE, p.BANK, p.people, p.match, p.apartIdx, p.drawSource, p.isRedraw);
  }

  function doDraw(CORE, BANK) {
    /* SPEC-SS-MEASURE-02 (Nov 23, 2026): the Draw press itself is
       measured, before any validation — failed attempts were
       invisible because draw_started and draw_created are not
       nested (83 vs 95 persons in the Nov 23 audit). A failure
       carries one coarse reason word only; never a name or a
       form value. doDraw is reached only from the Draw button. */
    track("draw_pressed", { tool: "secret-santa" });
    var drawSource = "direct";
    var people = gatherPeople();
    if (people.length < 3) { track("draw_validation_failed", { tool: "secret-santa", reason: "too-few-names" }); showErr(S.errFew); return; }
    var seen = Object.create(null);
    for (var i = 0; i < people.length; i++) {
      var key = people[i].name.toLowerCase();
      if (seen[key]) { track("draw_validation_failed", { tool: "secret-santa", reason: "other" }); showErr(S.errDupe); return; }
      seen[key] = true;
    }
    hideErr();
    /* SPEC-SS-REVEALBATCH-01: the pending hand-back source is
       claimed by the first draw that actually starts (a failed
       validation above does not burn it) and cleared, so later
       draws in the session read "direct" again. */
    if (pendingStartSource) { drawSource = pendingStartSource; pendingStartSource = null; }
    track("tool_start", { tool: "secret-santa", entry: "draw", people_count: people.length, start_source: drawSource, names_mode: "rows" });
    var isRedraw = !!lastRec;
    try {
      var prev = localStorage.getItem("ss_draw_v1");
      if (prev) isRedraw = true;
    } catch (e) {}
    var indexOf = Object.create(null);
    people.forEach(function (p, i) { indexOf[p.rowId] = i; });
    var apartIdx = [];
    pairs.forEach(function (pair) {
      if (indexOf[pair[0]] != null && indexOf[pair[1]] != null) apartIdx.push([indexOf[pair[0]], indexOf[pair[1]]]);
    });
    var seed = CORE.randomSeed();
    var match = CORE.drawGroup(people.length, apartIdx, seed);
    if (!match) {
      track("draw_validation_failed", { tool: "secret-santa", reason: "exclusions-conflict" });
      showErr(people.length <= 4 && apartIdx.length ? S.errDrawSmall : S.errDraw);
      return;
    }
    /* SPEC-SS-FINALITY-01 (Nov 29, 2026): before the new draw
       seals, check the saved draw on this device — a same-group
       redraw after links already went out gets the warning, and
       the tail holds until the organizer chooses. See the
       FINALITY block above doDraw. */
    var prevFinal = finalityPrev(people);
    if (prevFinal) {
      pendingDraw = { CORE: CORE, BANK: BANK, people: people, match: match, apartIdx: apartIdx, drawSource: drawSource, isRedraw: isRedraw, prev: prevFinal };
      renderFinalityWarning(prevFinal);
      return;
    }
    finishDraw(CORE, BANK, people, match, apartIdx, drawSource, isRedraw);
  }

  /* SPEC-SS-FINALITY-01: the completed-draw tail — everything
     from the draw id on — as its own function, so the finality
     warning can hold a finished draw here and run the exact
     same tail on "Draw again anyway". An unwarned draw runs it
     immediately; statement order inside is untouched. */
  function finishDraw(CORE, BANK, people, match, apartIdx, drawSource, isRedraw) {
    currentDrawId = trkHex(CORE, 32);
    var rand = CORE.rng(CORE.randomSeed());
    // Free-text budget (Task M): the typed text (cleaned, capped)
    // or "" when a band was tapped. `bf` below is what everyone
    // reads; the band is resolved from it just below.
    var budgetFree = currentBudgetFree(CORE);
    // SPEC-SS-FREEBAND-01 (Nov 22, 2026): a free-text budget bands
    // by its own amount (CORE.resolveFreeBand) instead of silently
    // resolving as the middle band — the picks and the token's `b`
    // now carry the band the typed amount belongs to, while every
    // display still prefers `bf` verbatim. With no free text this
    // line changes nothing: `band` stays the tapped chip's band.
    if (budgetFree) band = CORE.resolveFreeBand(budgetFree);
    var bandLabel = BANDS.filter(function (b) { return b.id === band; })[0].label;
    var groupName = CORE.stripInvisible(groupInput.value).trim();
    var orgName = meMarkedName();
    // SPEC-SS-DEAL-01 (Nov 22, 2026): the picks are dealt across
    // the whole draw (CORE.dealDrawPicks) — no idea repeats in
    // the group until the band pool is exhausted and reuse stays
    // balanced after that — instead of each person's six being
    // picked independently. Only pick selection changes; the
    // payload below keeps its exact shape.
    var dealtPicks = CORE.dealDrawPicks(BANK, band,
      people.map(function (giver, gi) { return people[match[gi]].interest; }), rand);
    var tokens = people.map(function (giver, gi) {
      var receiver = people[match[gi]];
      var picks = dealtPicks[gi];
      var payload = {
        v: 1,
        g: groupName || "Secret Santa",
        b: bandLabel,
        you: giver.name,
        got: receiver.name,
        pi: picks.map(function (p) { return p.id; })
      };
      // Optional key, present only when the organizer typed a
      // free-text budget; without it the token is byte-identical
      // in shape to every token before this change.
      if (budgetFree) payload.bf = budgetFree;
      // Optional organizer name, present only when the organizer
      // marked their row (SPEC-SS-THATSME-01; the value is the
      // marked row's name — the same o the retired field used to
      // supply under SPEC-SS-TRANSPARENCY-01); without a mark the
      // token is byte-identical in shape to every token minted
      // while the field was gone.
      if (orgName) payload.o = orgName;
      return { giver: giver.name, token: CORE.makeToken(payload) };
    });
    track("tool_complete", mergeProps({ tool: "secret-santa", entry: "draw", results_count: tokens.length, start_source: drawSource, names_mode: "rows" }, drawIdProps()));
    track("draw_created", mergeProps(mergeProps(mergeProps({ people_count: people.length, group_size_bucket: groupSizeBucket(people.length), restrictions: apartIdx.length > 0, start_source: drawSource }, drawIdProps()), firstTouchProps()), parentDrawProps()));
    try { localStorage.setItem("ss_organizer_v1", String(Date.now())); } catch (e) {}
    var rec = {
      v: 1,
      group: groupName || "Secret Santa",
      customGroup: !!groupName,
      budget: bandLabel,
      date: todayISO(),
      names: people.map(function (p) { return p.name; }),
      pairs: apartIdx.length,
      wish: {},
      sent: [],
      trk: makeTrk(CORE, people.map(function (p) { return p.name; })),
      links: tokens.map(function (t) { return { for: t.giver, token: t.token }; }),
      isRedraw: isRedraw,
      did: currentDrawId
    };
    // The record keeps the band in `budget` — the resolved band
    // for a free-text draw (SPEC-SS-FREEBAND-01), the tapped band
    // otherwise — so every existing reader keeps working, and the
    // typed text in `bf`, present only for a free-text draw.
    if (budgetFree) rec.bf = budgetFree;
    if (orgName) rec.o = orgName;
    // SPEC-SS-MANAGEFIX-01 (Nov 18, 2026): the keep-apart
    // pairs as NAMES, beside the count — the group
    // registration below hands them to the links worker,
    // which stores them only when they validate in full.
    // They are what lets a later remove/replace fix on the
    // manage page prove the pairs still hold.
    if (apartIdx.length) {
      rec.ex = apartIdx.map(function (pr) {
        return [people[pr[0]].name, people[pr[1]].name];
      });
    }
    if (ES) rec.lang = "es";
    if (PT) rec.lang = "pt";
    lastRec = rec;
    saveRec(rec);
    // SPEC-SS-DRAFT-01: the draft's job is done — the saved-draw
    // kit (ss_draw_v1, just written) is the post-draw mechanism.
    clearDraft("draw_complete");
    form.hidden = true;
    setFormChrome(false);
    share.hidden = false;
    renderShare(rec);
    mount.scrollIntoView({ block: "start" });
    mintShortLinks(CORE, rec);
    startCeremony(rec);
  }

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      s.src = src;
      s.onload = resolve;
      s.onerror = reject;
      document.head.appendChild(s);
    });
  }
  drawBtn.addEventListener("click", function () {
    if (window.SS_CORE && window.SS_BANK) { doDraw(window.SS_CORE, window.SS_BANK.ideas); return; }
    drawBtn.disabled = true;
    var old = drawBtn.textContent;
    drawBtn.textContent = S.drawing;
    var chain = Promise.resolve();
    if (!window.SS_BANK) chain = chain.then(function () { return loadScript("/bank.js"); });
    if (!window.SS_CORE) chain = chain.then(function () { return loadScript("/core.js"); });
    chain.then(function () {
      drawBtn.disabled = false;
      drawBtn.textContent = old;
      doDraw(window.SS_CORE, window.SS_BANK.ideas);
    }).catch(function () {
      drawBtn.disabled = false;
      drawBtn.textContent = old;
      showErr(S.errDraw);
    });
  });

  /* SPEC-SS-CONVERGE-01 (Nov 18, 2026): prefill bridge. The homepage
     (index.html) runs this module as its organizer form now; its
     long-standing prefill paths (a saved draw run back, a reveal
     hand-back roster, a connector setup link, the sample draft)
     hand their values over through this one door instead of writing
     into a form of their own. Purely additive: pages that never set
     a prefill see no change. Fields apply only when present, and a
     group name never overwrites a field that already holds text
     unless groupForce is set. Keep-apart pairs arrive as index
     pairs into the names array; when any land, the pairs disclosure
     opens so set exclusions are never invisible. */
  var prefillNote = el("p", "vd-prefillnote");
  prefillNote.hidden = true;
  card.insertBefore(prefillNote, form);
  function applyPrefill(p) {
    if (!p || typeof p !== "object") return 0;
    if (validDrawId(p.parentDrawId)) parentDrawId = p.parentDrawId;
    /* SPEC-SS-REVEALBATCH-01 (Nov 23, 2026): a hand-back landing
       marks this session's first draw with start_source
       "handback" (the shell's applyWarmState sends it), so the
       handback click-to-start conversion is countable apart
       from direct draws. Consumed by the first doDraw. */
    if (p.startSource === "handback") pendingStartSource = "handback";
    if (typeof p.note === "string" && p.note) {
      prefillNote.textContent = p.note;
      prefillNote.hidden = false;
    }
    if (typeof p.group === "string" && p.group && (p.groupForce || !groupInput.value || groupAuto)) {
      groupInput.value = Array.from(p.group).slice(0, 40).join("");
      groupInput.dispatchEvent(new Event("input", { bubbles: true }));
    }
    if (typeof p.bf === "string" && p.bf) {
      bandFree = true;
      var fb = BANDS.filter(function (b) { return b.id === p.band; })[0];
      band = fb ? fb.id : band; // a band applied just before stays the fallback
      chipBtns.forEach(function (c) { c.setAttribute("aria-pressed", "false"); });
      paintBudgetFree();
      freeInput.value = Array.from(p.bf).slice(0, BUDGET_FREE_MAX).join("");
    } else if (typeof p.band === "string" && p.band) {
      var bi = -1;
      BANDS.forEach(function (b, i) { if (b.id === p.band) bi = i; });
      if (bi >= 0) {
        bandFree = false;
        paintBudgetFree();
        band = p.band;
        chipBtns.forEach(function (c, i) { c.setAttribute("aria-pressed", BANDS[i].id === band ? "true" : "false"); });
      }
    }
    var applied = 0;
    if (Array.isArray(p.names) && p.names.length) {
      // SPEC-SS-DRAFT-01: a landing roster replaces the form's
      // roster whole — keep-apart pairs belong to a roster, so a
      // prefill never inherits pairs from whatever the form held
      // before (a restored draft, a half-edited list). The pairs
      // this same prefill carries land on the emptied slate below.
      pairs = [];
      renderPairChips();
      // SPEC-SS-THATSME-01: a landing roster replaces the people,
      // so a mark from the roster it replaces must not silently
      // land on whoever fills the same row — the mark clears
      // with the roster. (A stored draft re-marks by name after
      // its landing, in applyStoredDraft.)
      meRowId = null;
      var clean = [];
      p.names.forEach(function (n) {
        var v = String(n == null ? "" : n).trim();
        if (v && clean.indexOf(v) === -1) clean.push(v);
      });
      clean = clean.slice(0, MAX_PEOPLE);
      while (peopleBox.children.length < clean.length) addRow();
      var filled = [];
      for (var i = 0; i < peopleBox.children.length; i++) {
        var inp = peopleBox.children[i].querySelector(".vd-name");
        if (!inp) continue;
        inp.value = i < clean.length ? clean[i] : "";
        if (i < clean.length) filled.push(inp);
      }
      filled.forEach(function (inp2) { inp2.dispatchEvent(new Event("input", { bubbles: true })); });
      paintMe();
      applied = clean.length;
      if (Array.isArray(p.pairs) && p.pairs.length && applied) {
        var landed = 0;
        p.pairs.forEach(function (pr) {
          if (!Array.isArray(pr)) return;
          var ra = peopleBox.children[pr[0]], rb = peopleBox.children[pr[1]];
          if (!ra || !rb || ra === rb) return;
          var ida = ra.dataset.rowId, idb = rb.dataset.rowId;
          var dup = pairs.some(function (x) {
            return (String(x[0]) === ida && String(x[1]) === idb) || (String(x[0]) === idb && String(x[1]) === ida);
          });
          if (!dup) { pairs.push([ida, idb]); landed++; }
        });
        if (landed) { renderPairChips(); details.open = true; }
      }
    }
    // SPEC-SS-DRAFT-01: whatever the bridge leaves in the form is
    // the draft now — the store mirrors the visible form.
    saveDraft();
    return applied;
  }
  /* SPEC-SS-DRAFT-01: restore the on-device draft through the same
     bridge, before any queued prefill applies — an explicit arrival
     (a setup link, a hand-back roster) always wins over the passive
     draft, and the bridge's closing save keeps the store mirrored
     to whatever the form ends up showing. A stored draft that no
     longer holds anything once it lands is cleared, not kept. */
  /* Land a stored draft object (the ss_draft_v1 shape) in the
     form, through the prefill bridge — shared by restoreDraft
     and the Start-fresh undo (DRAFT-02), so both paths land a
     draft in exactly the same way. */
  function applyStoredDraft(d) {
    var p = { groupForce: true };
    if (typeof d.group === "string" && d.group) p.group = d.group;
    if (BANDS.some(function (b) { return b.id === d.band; })) p.band = d.band;
    if (Array.isArray(d.pairs) && d.pairs.length) p.pairs = d.pairs;
    p.names = Array.isArray(d.names) ? d.names : [];
    applyPrefill(p);
    /* SPEC-SS-THATSME-01 draft migration: the mark a draft
       carries (d.me, the new shape) — or the retired field's
       value (d.org, drafts saved before this ship) — lands as
       the row mark only when it matches exactly one roster
       row; no match or several matches drop it silently. The
       save re-mirrors the landed state, so a pre-ship draft is
       rewritten in the new shape the first time it lands. */
    var wantMe = (typeof d.me === "string" && d.me) ? d.me
      : (typeof d.org === "string" ? d.org : "");
    if (wantMe) { markRowByName(wantMe); saveDraft(); }
    var draftBf = typeof d.bf === "string" ? Array.from(d.bf).slice(0, BUDGET_FREE_MAX).join("") : "";
    if (d.free && !draftBf.replace(/[\s\u200b-\u200d\ufeff]/g, "")) {
      // BUDGET-DEFAULT-01 (Nov 22, 2026): a bare tap on the free
      // chip saves free set with an empty text, and restoring that
      // used to reopen the form on Other amount with an empty
      // field — a state that carries no budget at all (Billy's
      // flag: "the default was other"). It lands on the $25-$50
      // default instead, and the save below re-mirrors the
      // corrected state so the empty free flag does not return.
      bandFree = false;
      band = "m2550";
      chipBtns.forEach(function (c, i) { c.setAttribute("aria-pressed", BANDS[i].id === band ? "true" : "false"); });
      paintBudgetFree();
      freeInput.value = "";
      saveDraft();
    } else if (d.free) {
      // Free-text mode is the one state the bridge cannot express;
      // land it directly, then re-mirror.
      bandFree = true;
      if (BANDS.some(function (b) { return b.id === d.band; })) band = d.band;
      chipBtns.forEach(function (c) { c.setAttribute("aria-pressed", "false"); });
      paintBudgetFree();
      freeInput.value = draftBf;
      saveDraft();
    }
  }
  /* SPEC-SS-CIRC-02 (Nov 29, 2026): the saved-draw restore strip
     — the variant pages' half of the return path. This module's
     header promises a draw made here "shows up in the homepage's
     saved-draw and manage surfaces on a return visit", but nothing
     told a returning organizer that, and an organizer who came
     back to THIS page (a bookmark, a search result, the same
     ChatGPT link that first brought them) met a fresh empty form:
     their draw sat on the device, invisible. The Nov 23 draw-death
     forensic is why this matters: draws that ever circulate get
     their first recipient open within hours or never, so a second
     session is the only revival a quiet draw gets — and the
     manage page's 21.9% return rate says most organizers never
     find their way back at all. The strip is that session's door:
     the saved progress, who is still to send, Keep sending (the
     kit itself, re-rendered from the record — the walk's marks
     live in the record, so it resumes exactly where it stopped),
     and the manage page for watching opens. It renders only where
     the homepage's saved-draw section does not exist (that section
     is the same door, richer — one door per page), only for a
     record that validates the way the homepage's own load does
     (every token parses and names its owner), and it never blocks
     the form: the form stays live below it, and Hide puts it away
     for this visit. No new state is written; the record is
     untouched until a kit action marks it, exactly as before. */
  var restoredRec = null;
  var restoreStripEl = null;
  function loadSavedDraw() {
    try {
      // The core arrives as window.SS_CORE (core.js loads ahead of
      // this module on every surface); there is no bare CORE in
      // this scope — the one older bare reference elsewhere in
      // this file fails silent inside its own try/catch, and this
      // loader must not inherit that failure.
      var C = window.SS_CORE;
      if (!C) return null;
      var raw = localStorage.getItem("ss_draw_v1");
      if (!raw) return null;
      var rec = JSON.parse(raw);
      if (!rec || !Array.isArray(rec.links) || rec.links.length < 3) return null;
      for (var i = 0; i < rec.links.length; i++) {
        var l = rec.links[i];
        if (!l || typeof l.for !== "string" || typeof l.token !== "string") return null;
        var p = null;
        try { p = C.parseToken(l.token); } catch (e) {}
        if (!p || p.you !== l.for) return null;
      }
      return rec;
    } catch (e) { return null; }
  }
  function paintRestoreStrip() {
    if (document.getElementById("savedDraw")) return;
    if (restoreStripEl) return;
    if (!window.SS_CORE) {
      // Several variant surfaces load no core.js at all — the draw
      // lazy-loads it on Draw (the chain below in this module).
      // The strip needs the same courtesy: load it, then paint.
      loadScript("/core.js").then(function () { paintRestoreStrip(); }).catch(function () {});
      return;
    }
    var rec = loadSavedDraw();
    if (!rec) return;
    restoredRec = rec;
    var sent = handedOthers(rec);
    var total = othersTotal(rec);
    var ownS = ownNameFor(rec);
    var left = [];
    rec.links.forEach(function (l) { if (l.for !== ownS && sent.indexOf(l.for) === -1) left.push(l.for); });
    var strip = el("div", "vd-restore");
    strip.appendChild(el("p", "vd-restore-line",
      S.savedTitle + (rec.group ? " \u00b7 " + rec.group : "")));
    strip.appendChild(el("p", "vd-restore-sub",
      (total > 0 && !left.length) ? S.allHandedOff : S.sharedOf(sent.length, total)));
    if (left.length) strip.appendChild(el("p", "vd-restore-sub", S.stillToSend(left.join(", "))));
    var btns = el("div", "vd-restore-btns");
    if (left.length) {
      var keep = el("button", "vd-sharebtn vd-restore-keep", S.savedKeep);
      keep.type = "button";
      keep.addEventListener("click", function () {
        // The mint settled when the draw was made; say so, so the
        // re-rendered kit reads "Link ready", never "Preparing".
        restoredRec.mintSettled = true;
        form.hidden = true;
        setFormChrome(false);
        share.hidden = false;
        renderShare(restoredRec);
        mount.scrollIntoView({ block: "start" });
      });
      btns.appendChild(keep);
    }
    if (rec.sl && rec.sl.m) {
      var mo = el("a", "vd-manage-open", S.manageOpen);
      mo.href = BASE + "/g/" + rec.sl.m;
      mo.target = "_blank";
      mo.rel = "noopener";
      btns.appendChild(mo);
    }
    var hide = el("button", "vd-restore-hide", S.savedHide);
    hide.type = "button";
    hide.addEventListener("click", function () { strip.remove(); restoreStripEl = null; });
    btns.appendChild(hide);
    strip.appendChild(btns);
    card.insertBefore(strip, form);
    restoreStripEl = strip;
  }

  function restoreDraft() {
    var raw = storeRead(DRAFT_KEY);
    if (!raw) return;
    var d = null;
    try { d = JSON.parse(raw); } catch (e) {}
    if (!d || d.v !== 1 || !Array.isArray(d.names)) { clearDraft("invalid"); return; }
    applyStoredDraft(d);
    if (!draftHasContent(draftSnapshot())) { clearDraft("invalid"); return; }
    track("draft_restored", { tool: "secret-santa",
      names_bucket: namesBucket(d.names.length) });
  }
  restoreDraft();
  paintRestoreStrip();
  window.__SS_VDRAW_APPLY__ = applyPrefill;
  /* SPEC-SS-GROUPNAME-01: the generator, exposed in the same
     spirit as the bridge above so the suite and the rendered
     walks can verify the banks and the no-repeat rule against
     the real picker instead of a copy of it. */
  window.__SS_GROUPNAME__ = { next: genGroupName, banks: GROUP_BANKS };
  /* Nov 23, 2026: bring the populated form into view after a
     prefill (Start from the sample). The plain scrollIntoView on
     the mount proved unreliable in the wild — Billy on desktop:
     the roster copied into the form but the page never moved, so
     the tap looked dead (a smooth scroll stranded mid-flight, e.g.
     by the bridge's timed focus, leaves the form off-screen).
     Scroll the window explicitly to the mount's position (smooth,
     or instant under prefers-reduced-motion), then verify once:
     if the form's first field is still outside the viewport,
     land instantly. The mount's top carries the form's first
     field, and landing it at the viewport top keeps that field
     clear of the fixed Helper button at the bottom. */
  function scrollFormIntoView() {
    var reduce = false;
    try { reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) {}
    function targetY() {
      return Math.max(0, mount.getBoundingClientRect().top + window.scrollY - 12);
    }
    function go(behavior) {
      try { window.scrollTo({ top: targetY(), behavior: behavior }); }
      catch (e) { window.scrollTo(0, targetY()); }
    }
    go(reduce ? "auto" : "smooth");
    setTimeout(function () {
      var first = mount.querySelector("input");
      if (!first) return;
      var fr = first.getBoundingClientRect();
      if (fr.top < 0 || fr.top > window.innerHeight - 60) go("auto");
    }, reduce ? 60 : 650);
  }
  window.__SS_VDRAW_SCROLL__ = scrollFormIntoView;
  if (window.__SS_VDRAW_PREFILL__) {
    var queuedPrefill = window.__SS_VDRAW_PREFILL__;
    window.__SS_VDRAW_PREFILL__ = null;
    applyPrefill(queuedPrefill);
  }
  /* DRAFT-02: a Start-fresh undo offer that survived a reload.
     The mirror lives in sessionStorage, so it is this tab's
     own recent clear and nothing older; it is offered only
     when the form is empty (a restored draft or a landing
     roster always wins over it). */
  try {
    var undoRaw = sessionStorage.getItem(DRAFT_UNDO_KEY);
    if (undoRaw && !draftHasContent(draftSnapshot())) {
      var undoDoc = JSON.parse(undoRaw);
      if (undoDoc && undoDoc.v === 1 && Array.isArray(undoDoc.names) &&
          draftHasContent({ group: undoDoc.group || "", band: undoDoc.band || "m2550",
            free: !!undoDoc.free, bf: undoDoc.bf || "",
            names: undoDoc.names, pairs: undoDoc.pairs || [] })) {
        undoSnapshot = undoDoc;
        paintDraftBar();
      }
    }
  } catch (e) {}
  /* DRAFT-02: pageshow safety net. On a back/forward-cache
     restore the module does not re-run, so an init-time
     restore can be skipped entirely; if this page instance
     comes back with an empty form while a draft sits in a
     store, land it once. */
  window.addEventListener("pageshow", function (e) {
    if (!e.persisted) return;
    if (draftHasContent(draftSnapshot())) return;
    if (storeRead(DRAFT_KEY)) restoreDraft();
  });
})();
