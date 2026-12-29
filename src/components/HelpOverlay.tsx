// 操作説明オーバーレイ。

export function HelpOverlay(props: { onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-20 flex items-end justify-center bg-black/65 p-0 sm:items-center sm:p-6" role="dialog" aria-label="操作説明">
      <div className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-[#151c3a] p-5 text-[#f4f6ff] shadow-xl sm:rounded-3xl">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-black">操作説明</h2>
          <button type="button" onClick={props.onClose} aria-label="閉じる" className="rounded-lg bg-[#232c55] px-3 py-1.5 font-bold">✕</button>
        </div>
        <div className="mt-3 space-y-4 text-sm leading-relaxed text-[#c7d2f2]">
          <section>
            <h3 className="font-bold text-[#ffe66d]">📱 スマートフォン</h3>
            <ul className="mt-1 list-disc space-y-1 pl-5">
              <li>画面を指でなぞると、セバスチャンが追従します。指で隠れないよう、セバスチャンは<strong>指の少し上</strong>に表示されます。</li>
              <li>指で触れている間、弾を連射します。離すと止まります。</li>
              <li>右下の大きな「アイテム」ボタンで、装備した支援アイテムを1回だけ使えます。</li>
              <li>横画面がおすすめです（縦画面でも遊べます）。</li>
            </ul>
          </section>
          <section>
            <h3 className="font-bold text-[#ffe66d]">🖱 PC</h3>
            <ul className="mt-1 list-disc space-y-1 pl-5">
              <li>マウスカーソルにセバスチャンが追従します。</li>
              <li>左クリックを押している間、0.3秒間隔で連射します。</li>
              <li>スペースキーでアイテム使用、Esc / P で一時停止。</li>
              <li>矢印キー・WASDでも移動、Z長押しでも連射できます。</li>
            </ul>
          </section>
          <section>
            <h3 className="font-bold text-[#ffe66d]">🎯 ルール</h3>
            <ul className="mt-1 list-disc space-y-1 pl-5">
              <li>ボスの<strong>顔が弱点</strong>です。黄色くゆるやかに点滅する顔に弾を当てるとエビデンスHPが減ります。体やシールドに当たった弾は、黄色いまま落下弾に変わってしまうので注意（落下弾に触れるとダメージ）。</li>
              <li>最終戦Dr.Hayakawaは<strong>装甲シャッター</strong>が上下し、顔が現れた時だけダメージが通ります。装甲が閉まっている間に<strong>右・中央・左へランダムに移動</strong>するので、残像と「移動先」マーカーを見て位置を把握しましょう。現れるたびに散弾・自機追尾弾（紫のダイヤ）・魔法陣のタマ・三連レーザーの4種からランダムで攻撃してきます（予兆表示あり）。三連レーザーはセバスチャンのいる向きへランダムな3方向に撃つので、ピンクの照準線の隙間へ移動して避けましょう（方向は照準線が出た時点で固定されます）。</li>
              <li>参謀HONMAは上下だけでなく<strong>左右にもゆっくり往復</strong>します。HONMAとDr.Hayakawaの魔法陣やタマ・弾は、<strong>セバスチャンのいる側</strong>に現れてそちらへ飛んできます。ボスが左にいる時は右方向へ攻撃が来るので注意。HONMAは時々、セバスチャンの位置を狙う<strong>レーザー</strong>も撃ってきます。赤い照準線が出たら線から逃げましょう（発射直前に方向が固定されるので、最後に動けば避けられます）。Dr.Hayakawaの三連レーザーは狙い撃ちではなくランダムな3方向です。</li>
              <li>魔法陣のタマ（オレンジの玉）は<strong>自機弾3発で破壊</strong>できます。玉の上の黄色い点が残り耐久です。破壊すれば分裂弾も出ません。</li>
              <li>MATSUMOTOは画面の端から端まで縦横無尽に動き回りながら撃ってきます。赤い破線と的の予兆が出たら、狙われた場所から離れましょう（突進してきます）。KUMAのシールドからは追尾弾（紫のダイヤ）もランダムに飛んできます。Dr.Hayakawaの追尾弾は高速ですが、急に方向を変えると振り切れます。</li>
              <li>セバスチャンは格闘ゲームのように<strong>常にボスのいる方向</strong>を向き、弾もその方向へ飛びます。ボスを飛び越えて反対側へ回り込むと、向きと弾の方向が反転します（オルカやイワミも向きに合わせて動きます）。</li>
              <li>被弾するとHP-1。直後は少しの間無敵になり点滅します。</li>
              <li>上から落ちてくるコーヒー（HP+1）／ミルクティー（HP+2）を取ると回復します。</li>
              <li>勝つと次のステージが開放され、進行状況は保存されます。</li>
            </ul>
          </section>
          <p className="rounded-xl bg-[#0b1026] p-3 text-xs text-[#8fa3c8]">
            🔊 効果音とBGMが流れます。音量に注意してください。画面上部のスピーカーボタンでいつでも消せます。
          </p>
        </div>
        <button type="button" onClick={props.onClose} className="mt-4 w-full rounded-xl bg-[#2ee66b] px-4 py-3 font-bold text-[#04240f]">
          わかった
        </button>
      </div>
    </div>
  );
}
