package atlas

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"sync"
	"time"

	appsv1 "k8s.io/api/apps/v1"
	corev1 "k8s.io/api/core/v1"
	"k8s.io/apimachinery/pkg/api/resource"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/runtime"
	"k8s.io/apimachinery/pkg/watch"
	appsclient "k8s.io/client-go/kubernetes/typed/apps/v1"
	coreclient "k8s.io/client-go/kubernetes/typed/core/v1"
	"k8s.io/client-go/rest"
	"k8s.io/client-go/tools/cache"
)

type Cluster struct {
	mu    sync.RWMutex
	pools map[string]Scale
	pods  cache.SharedInformer
	usage func(context.Context) ([]podUsage, error)
}

func (cluster *Cluster) Scale(pool string) Scale {
	cluster.mu.RLock()
	defer cluster.mu.RUnlock()
	return cluster.pools[pool]
}

func (cluster *Cluster) Watch(ctx context.Context, store Store, namespace string) {
	config, err := rest.InClusterConfig()
	if err != nil {
		slog.Warn("Kubernetes observation unavailable", "error", err)
		return
	}
	apps, err := appsclient.NewForConfig(config)
	if err != nil {
		slog.Error("Kubernetes apps client failed", "error", err)
		return
	}
	core, err := coreclient.NewForConfig(config)
	if err != nil {
		slog.Error("Kubernetes core client failed", "error", err)
		return
	}
	deployments := apps.Deployments(namespace)
	pods := core.Pods(namespace)
	emit := func(pool string, event Event) {
		entry, cancel := context.WithTimeout(ctx, 4*time.Second)
		defer cancel()
		if err := store.Observe(entry, pool, event); err != nil && ctx.Err() == nil {
			slog.Warn("could not record Kubernetes observation", "error", err)
		}
	}
	deploymentWatch := &cache.ListWatch{
		ListWithContextFunc: func(ctx context.Context, options metav1.ListOptions) (runtime.Object, error) {
			options.LabelSelector = "app=atlas-worker"
			return deployments.List(ctx, options)
		},
		WatchFuncWithContext: func(ctx context.Context, options metav1.ListOptions) (watch.Interface, error) {
			options.LabelSelector = "app=atlas-worker"
			return deployments.Watch(ctx, options)
		},
	}
	workerDeployments := cache.NewSharedInformer(deploymentWatch, &appsv1.Deployment{}, 0)
	updateDeployment := func(value any, record bool) {
		deployment, ok := value.(*appsv1.Deployment)
		if !ok || deployment.Spec.Replicas == nil {
			return
		}
		pool := deployment.Labels["atlas-pool"]
		next := Scale{Desired: int(*deployment.Spec.Replicas), Ready: int(deployment.Status.ReadyReplicas), Available: true}
		cluster.mu.Lock()
		previous := cluster.pools[pool]
		cluster.pools[pool] = next
		cluster.mu.Unlock()
		if record && previous.Available && previous.Desired != next.Desired {
			emit(pool, Event{Actor: "AUTOSCALER", Kind: "REPLICAS_CHANGED", Resource: deployment.Name,
				Message: fmt.Sprintf("Requested %d → %d worker replicas", previous.Desired, next.Desired)})
		}
		if record && previous.Available && previous.Ready != next.Ready {
			emit(pool, Event{Actor: "KUBERNETES", Kind: "CAPACITY_CHANGED", Resource: deployment.Name,
				Message: fmt.Sprintf("%d of %d worker replicas are ready", next.Ready, next.Desired)})
		}
	}
	_, _ = workerDeployments.AddEventHandler(cache.ResourceEventHandlerDetailedFuncs{
		AddFunc:    func(value any, initial bool) { updateDeployment(value, !initial) },
		UpdateFunc: func(_, next any) { updateDeployment(next, true) },
		DeleteFunc: func(value any) {
			if tombstone, ok := value.(cache.DeletedFinalStateUnknown); ok {
				value = tombstone.Obj
			}
			if deployment, ok := value.(*appsv1.Deployment); ok {
				cluster.mu.Lock()
				delete(cluster.pools, deployment.Labels["atlas-pool"])
				cluster.mu.Unlock()
			}
		},
	})
	podWatch := &cache.ListWatch{
		ListWithContextFunc: func(ctx context.Context, options metav1.ListOptions) (runtime.Object, error) {
			options.LabelSelector = "app=atlas-worker"
			return pods.List(ctx, options)
		},
		WatchFuncWithContext: func(ctx context.Context, options metav1.ListOptions) (watch.Interface, error) {
			options.LabelSelector = "app=atlas-worker"
			return pods.Watch(ctx, options)
		},
	}
	workerPods := cache.NewSharedInformer(podWatch, &corev1.Pod{}, 0)
	_, _ = workerPods.AddEventHandler(cache.ResourceEventHandlerDetailedFuncs{
		AddFunc: func(value any, initial bool) {
			if pod, ok := value.(*corev1.Pod); ok && !initial {
				emit(pod.Labels["atlas-pool"], Event{Actor: "KUBERNETES", Kind: "WORKER_STARTING", Resource: pod.Name, Message: "Starting " + pod.Name})
			}
		},
		UpdateFunc: func(previous, current any) {
			before, oldOK := previous.(*corev1.Pod)
			after, newOK := current.(*corev1.Pod)
			if oldOK && newOK && restartCount(after) > restartCount(before) {
				emit(after.Labels["atlas-pool"], Event{Actor: "KUBERNETES", Kind: "CONTAINER_RESTARTED", Resource: after.Name, Message: "Restarted the worker container in " + after.Name})
			}
		},
	})
	cluster.pods = workerPods
	cluster.usage = func(ctx context.Context) ([]podUsage, error) {
		var response struct {
			Items []podUsage `json:"items"`
		}
		raw, err := core.RESTClient().Get().AbsPath("/apis/metrics.k8s.io/v1beta1/namespaces/" + namespace + "/pods").Do(ctx).Raw()
		if err == nil {
			err = json.Unmarshal(raw, &response)
		}
		return response.Items, err
	}
	go workerDeployments.RunWithContext(ctx)
	go workerPods.RunWithContext(ctx)
}

func NewCluster() *Cluster {
	return &Cluster{pools: make(map[string]Scale)}
}

func restartCount(pod *corev1.Pod) int32 {
	for _, status := range pod.Status.ContainerStatuses {
		if status.Name == "worker" {
			return status.RestartCount
		}
	}
	return 0
}

type podUsage struct {
	Metadata struct {
		Name string `json:"name"`
	} `json:"metadata"`
	Containers []struct {
		Name  string                       `json:"name"`
		Usage map[string]resource.Quantity `json:"usage"`
	} `json:"containers"`
}

type workerUsage struct {
	Pending, Restarts float64
	CPU, Memory       float64
	HasUsage          bool
}

func (cluster *Cluster) WorkerUsage(ctx context.Context) map[string]workerUsage {
	stats := make(map[string]workerUsage)
	if cluster.pods == nil {
		return stats
	}
	poolByPod := make(map[string]string)
	for _, obj := range cluster.pods.GetStore().List() {
		pod, ok := obj.(*corev1.Pod)
		if !ok {
			continue
		}
		pool := pod.Labels["atlas-pool"]
		if pool == "" {
			continue
		}
		poolByPod[pod.Name] = pool
		entry := stats[pool]
		entry.Restarts += float64(restartCount(pod))
		if pod.Status.Phase == corev1.PodPending {
			entry.Pending++
		}
		stats[pool] = entry
	}
	usage, err := cluster.usage(ctx)
	if err != nil {
		return stats
	}
	for _, pod := range usage {
		pool := poolByPod[pod.Metadata.Name]
		if pool == "" {
			continue
		}
		entry := stats[pool]
		for _, instance := range pod.Containers {
			if instance.Name != "worker" {
				continue
			}
			cpu, memory := instance.Usage["cpu"], instance.Usage["memory"]
			entry.CPU += cpu.AsApproximateFloat64()
			entry.Memory += memory.AsApproximateFloat64()
			entry.HasUsage = true
		}
		stats[pool] = entry
	}
	return stats
}
