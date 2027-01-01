// All distances in metres. +yaw turns the +X axis toward +Z, as in the WASM.
const TIERS={box:'Box',wall:'Wall',pillar:'Pillar',bar:'Rail',ramp:'Ramp',bridge:'Bridge',
  deck:'Deck',stair_block:'Terrace'};
const distanceTo=(p,a)=>Math.hypot(p[0]-a.x,p[1]-a.y,p[2]-a.z);
function ahead(path,d) {
  for(let i=1;i<path.length;i++)if(dist(path[i],path[0])>d)return path[i];
  return path.at(-1);
}
const dist = (p,q) => Math.hypot(p[0]-q[0],p[1]-q[1],p[2]-q[2]);
const unit = (dx,dz) => { const d = Math.hypot(dx,dz) || 1; return [dx/d,dz/d]; };
const sign = Math.sign;
function obstacle(o) {
  const c = Math.cos(o.yaw), s = Math.sin(o.yaw), w = o.sx/2, d = o.sz/2;
  const slope = o.kind==='ramp' ? (o.ramp_dir==='+z' ? 1 : -1)*(o.y_top-o.rise_from)/o.sz : 0;
  const mid = slope ? (o.y_top+o.rise_from)/2 : o.y_top;
  return {...o, c,s,w,d,
    top(x,z) { return mid+((z-o.z)*c-(x-o.x)*s)*slope; },
    gap(x,z) {
      const dx=x-o.x, dz=z-o.z;
      if (o.radius) return Math.hypot(dx,dz)-o.radius;
      const u=Math.abs(c*dx+s*dz)-w, v=Math.abs(c*dz-s*dx)-d;
      return Math.max(u,v)<=0 ? Math.max(u,v) : Math.hypot(Math.max(u,0),Math.max(v,0));
    },
    // Exact ray / oriented rectangle or cylinder. Exclude the current carrier.
    hit(x,z,dx,dz) {
      const u=(x-o.x)*c+(z-o.z)*s, v=(z-o.z)*c-(x-o.x)*s;
      const a=c*dx+s*dz || 1e-10, b=c*dz-s*dx || 1e-10;
      if (o.radius) {
        const t=-(u*a+v*b), det=o.radius**2-(u*b-v*a)**2;
        return t>0 && det>=0 ? t-Math.sqrt(det) : Infinity;
      }
      const near=Math.max((-u-sign(a)*w)/a,(-v-sign(b)*d)/b);
      const far=Math.min((-u+sign(a)*w)/a,(-v+sign(b)*d)/b);
      return near>0 && near<=far ? near : Infinity;
    }
  };
}

// Use the native navgraph for the visible routes. A separate
// browser grid cannot see the same ledge jumps or distinguish stacked paths.
export class Planner {
  constructor(arena,env) {
    this.arena=arena;
    this.env=env;
    this.objects=arena.obstacles.map(obstacle);
    this.nearby=[];
    this.lastTick=-1;
  }

  surface(me,role) {
    // The body can straddle an edge with its centre outside the footprint.
    const id=this.env.state[role==='runner'?63:31];
    return Math.abs(me.y-me.surface)<.006 ? this.objects[id] : null;
  }

  sensors(me,yaw) {
    const {x,z,y}=me;
    const nearest={box:100,bar:100,ramp:100};
    const nearby=this.nearby;nearby.length=0;
    for (const o of this.objects) {
      const gap=o.gap(x,z);
      if (Object.hasOwn(nearest,o.kind)) nearest[o.kind]=Math.min(nearest[o.kind],Math.max(0,gap));
      if (gap>6 || gap<0 || y>=o.y_top || (o.pass_under && y+1.81<o.y_bottom)) continue;
      nearby.push(o);
    }
    const rays=[];
    for (let i=0;i<8;i++) {
      const a=yaw+i*Math.PI/4, dx=Math.cos(a), dz=Math.sin(a);
      let d=Math.min(6,(this.arena.halfW-sign(dx)*x)/(Math.abs(dx)||1e-10),
        (this.arena.halfD-sign(dz)*z)/(Math.abs(dz)||1e-10));
      for (const o of nearby) d=Math.min(d,o.hit(x,z,dx,dz));
      rays.push(Math.max(0,d));
    }
    return {clearance_rays_8:rays,nearest_vault_dist:nearest.box,nearest_bar_dist:nearest.bar,nearest_ramp_dist:nearest.ramp};
  }

  // Both policies decide at 60 Hz. Only the displayed waypoints refresh at 10 Hz.
  replan(tick) {
    const data=this.env.telemetry();
    const chase=this.chase=data.tagger_path_wps,forks=this.forks=data.runner_escape_wps;
    if(chase.length<2 || forks.some(p=>p.length<2))throw new Error('Incomplete navigation telemetry');
    this.next=ahead(chase,.5);
    this.exit1=ahead(forks[0],1.3);this.exit2=ahead(forks[1],1.3);
    this.intercept=data.intercept_pt[0];
    this.pathDist=data.path_dist;
    this.lastTick=tick;
  }

  sample(view,role,yaw,tick) {
    const {tagger:t,runner:r}=view, me=view[role];
    if(tick===0 || tick<this.lastTick || this.lastTick<0 || Math.floor(tick/6)!==Math.floor(this.lastTick/6))
      this.replan(tick);
    const {chase,forks,intercept,next,exit1,exit2}=this;
    const surface=this.surface(me,role)?.kind;
    const tier=TIERS[surface] || (me.y>.015?'Air':'Ground');
    const gap=Math.hypot(t.x-r.x,t.y-r.y,t.z-r.z);
    let length=this.pathDist;
    if(tick!==this.lastTick) {
      // Keep the middle of the cached route, move its two endpoints.
      length=chase.length===2?gap:Math.max(gap,length+
        distanceTo(chase[1],t)-dist(chase[1],chase[0])+
        distanceTo(chase.at(-2),r)-dist(chase.at(-2),chase.at(-1)));
    }
    const features={
      path_dist:length,straight_dist:gap,
      next_wp_dx:next[0]-t.x,next_wp_dy:next[1]-t.y,next_wp_dz:next[2]-t.z,
      intercept_dx:intercept[0]-t.x,intercept_dz:intercept[2]-t.z,
      escape_dir1:unit(exit1[0]-r.x,exit1[2]-r.z),escape_dir2:unit(exit2[0]-r.x,exit2[2]-r.z),
      elev_diff:r.y-t.y,...this.sensors(me,yaw)
    };
    return {chase,forks,intercept,features,tier,yaw,me,role};
  }
}
