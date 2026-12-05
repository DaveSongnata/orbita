import { useEffect, useRef } from 'react';
import gsap from 'gsap';
import { useApp } from '../store';
import * as A from '../actions';
import { Icon } from './common';

/** Tela inicial: explica o uso em uma frase e oferece os dois caminhos */
export function Home() {
  const phase = useApp((s) => s.phase);
  const ref = useRef<HTMLDivElement>(null);
  const visible = phase === 'home';

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (visible) {
      gsap.set(el, { display: 'flex', pointerEvents: 'auto' });
      gsap.fromTo(el, { opacity: 0 }, { opacity: 1, duration: 0.6 });
      gsap.fromTo(el.querySelectorAll('.h-anim'), { opacity: 0, y: 26 }, { opacity: 1, y: 0, duration: 0.9, ease: 'expo.out', stagger: 0.07, delay: 0.1 });
    } else {
      gsap.to(el, { opacity: 0, duration: 0.45, pointerEvents: 'none', onComplete: () => gsap.set(el, { display: 'none' }) });
    }
  }, [visible]);

  return (
    <div className="home" ref={ref} style={{ display: 'none' }}>
      <div className="home-inner">
        <div className="boot-eyebrow h-anim">
          <i /> ROTEIRIZAÇÃO DE ENTREGAS · GRÁTIS · SEM CADASTRO
        </div>
        <h1 className="home-h h-anim">
          Suas entregas do dia,
          <br />
          <em>na melhor ordem.</em>
        </h1>
        <p className="home-p h-anim">
          Escolha a cidade, cadastre o hub, os veículos (com a carga de cada um) e os pedidos. O Órbita divide as entregas entre a frota, calcula
          a melhor sequência pelas ruas reais e mostra o horário de chegada em cada endereço — pronto para abrir no Google Maps ou no Waze do
          motorista.
        </p>
        <div className="home-cta h-anim">
          <button className="btn-primary" onClick={A.startCustom}>
            Criar minha rota {Icon.arrow}
          </button>
          <button className="btn-ghost" onClick={A.startDemo}>
            {Icon.play} Ver demonstração
          </button>
        </div>
        <div className="home-steps h-anim">
          <div>
            <b>01</b>
            <h4>Cadastro</h4>
            <p>Cidade, hub, veículos e pedidos (endereço + quantidade). Digite ou cole a lista.</p>
          </div>
          <div>
            <b>02</b>
            <h4>Otimização</h4>
            <p>Respeita a carga de cada veículo e acha a melhor ordem em milissegundos.</p>
          </div>
          <div>
            <b>03</b>
            <h4>Na rua</h4>
            <p>Roteiro com horários, rota no Google Maps, Waze e WhatsApp por veículo.</p>
          </div>
        </div>
        <div className="home-foot h-anim mono">Mapas OpenStreetMap · Rotas OSRM · Seu plano fica só no seu navegador</div>
      </div>
    </div>
  );
}
